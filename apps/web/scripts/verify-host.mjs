import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const output = fileURLToPath(new URL("../out/", import.meta.url));
const pages = [
  "/",
  "/simulator/",
  "/guide/",
  "/wallet/",
  "/readiness/",
  "/migration/",
  "/inspector/",
  "/privacy/",
  "/developers/",
  "/network/",
];
const chunks = "/_next/static/chunks/";
const offline = "/QuantumLens.html";
const checksum = "/SHA256SUMS.txt";
const digest = (body, encoding) => createHash("sha256").update(body).digest(encoding);

function origin(value) {
  if (
    typeof value === "string" &&
    /^https?:\/\/[^/?#@\s\\]+\/?$/.test(value) &&
    URL.canParse(value)
  ) {
    const url = new URL(value);
    if (url.protocol === "https:" || ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
      return url.origin;
  }
  throw new Error(
    "Provide a loopback HTTP or owned HTTPS preview origin without credentials or a path.",
  );
}

class CheckError extends Error {}

function requireCheck(ok, reason) {
  if (!ok) throw new CheckError(reason);
}

function directives(raw) {
  const policy = new Map();
  for (const directive of raw.split(";")) {
    if (!directive.trim()) continue;
    const [name, ...values] = directive.trim().split(/\s+/);
    const key = name.toLowerCase();
    requireCheck(!policy.has(key), "duplicate CSP directive");
    policy.set(key, values.join(" "));
  }
  return policy;
}

// Inspect the known export format only. Never fetch paths supplied by a response.
function checkDocument(path, bytes, scripts) {
  const html = bytes.toString("utf8");
  const meta = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/i);
  const policy = directives(meta?.[1] ?? "");
  const connect = path === "/network/" ? "'self'" : "'none'";
  for (const rule of ["default-src", "base-uri", "form-action"])
    requireCheck(policy.get(rule) === "'none'", `expected CSP ${rule} 'none'`);
  requireCheck(policy.get("connect-src") === connect, "unexpected CSP connect-src");
  requireCheck(policy.get("worker-src") === "blob:", "unexpected CSP worker-src");

  const allowed = new Set(["'wasm-unsafe-eval'"]);
  if (path !== offline) allowed.add("'self'");
  for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc\s*=/i.test(attributes)) {
      const source = attributes.match(/\bsrc="([^"]+)"/i)?.[1];
      requireCheck(path !== offline && scripts.has(source), "unexpected script source");
    }
    if (body) allowed.add(`'sha256-${digest(body, "base64")}'`);
  }
  const sources = policy.get("script-src")?.split(" ") ?? [];
  requireCheck(
    allowed.size === sources.length && [...allowed].every((item) => sources.includes(item)),
    "CSP script sources or hashes differ from the build",
  );
}

function checkHeaders(path, headers) {
  requireCheck(!headers.has("set-cookie"), "unexpected cookie");
  requireCheck(headers.get("referrer-policy") === "no-referrer", "expected no-referrer");
  requireCheck(headers.get("x-content-type-options") === "nosniff", "expected nosniff");
  requireCheck(
    headers.get("cross-origin-resource-policy") === "same-origin",
    "expected same-origin resource policy",
  );
  const type = headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (path.endsWith(".js")) {
    requireCheck(
      type === "text/javascript" || type === "application/javascript",
      "wrong script Content-Type",
    );
    return;
  }
  requireCheck(type === (path === checksum ? "text/plain" : "text/html"), "wrong Content-Type");
  requireCheck(
    headers.get("cache-control")?.split(/,\s*/).includes("no-store"),
    "expected no-store",
  );
  if (path === checksum) return;
  const policy = directives(headers.get("content-security-policy") ?? "");
  requireCheck(
    policy.get("frame-ancestors") === "'none'",
    "expected HTTP CSP frame-ancestors 'none'",
  );
  requireCheck(
    headers.get("x-frame-options")?.toUpperCase() === "DENY",
    "expected X-Frame-Options DENY",
  );
  const permissions = headers.get("permissions-policy")?.replaceAll(/\s/g, "").split(",") ?? [];
  requireCheck(
    ["camera=()", "microphone=()", "geolocation=()"].every((name) => permissions.includes(name)),
    "expected restrictive Permissions-Policy",
  );
}

async function compareResponse(request, url, path, expected) {
  const response = await request(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  try {
    requireCheck(response.status === 200, "unexpected HTTP status");
    checkHeaders(path, response.headers);
    let offset = 0;
    for await (const chunk of response.body) {
      const next = offset + chunk.byteLength;
      requireCheck(
        expected.subarray(offset, next).equals(chunk),
        "response bytes differ from the build",
      );
      offset = next;
    }
    requireCheck(offset === expected.length, "response bytes differ from the build");
  } finally {
    if (!response.bodyUsed) await response.body?.cancel();
  }
}

/** Check one owner-supplied preview against an independently trusted local export. */
export async function verifyHost(
  base = "http://127.0.0.1:3000/",
  { directory = output, request = fetch } = {},
) {
  const host = origin(base);
  const names = await readdir(join(directory, chunks)).catch(() => []);
  const scripts = new Set(
    names.filter((name) => /^[\w.-]+\.js$/.test(name)).map((name) => chunks + name),
  );
  if (!scripts.size) throw new Error("Missing local JavaScript assets. Run pnpm build first.");
  const files = [...pages, offline, checksum, ...scripts];
  let expectedSum;
  for (const path of files) {
    const target = join(directory, path.endsWith("/") ? `${path}index.html` : path);
    const bytes = await readFile(target).catch(() => null);
    if (!bytes) throw new Error(`Missing local build file for ${path}`);
    try {
      if (path.endsWith("/") || path === offline) checkDocument(path, bytes, scripts);
      if (path === offline) expectedSum = `${digest(bytes, "hex")}  QuantumLens.html\n`;
      if (path === checksum)
        requireCheck(bytes.toString("utf8") === expectedSum, "offline checksum mismatch");
      await compareResponse(request, host + path, path, bytes);
    } catch (error) {
      // Transport errors can contain private hostnames, redirect locations or response text.
      const reason = error instanceof CheckError ? error.message : "request failed or redirected";
      throw new Error(`${path} failed verification (${reason})`);
    }
  }
  return files.length;
}

if (import.meta.main) {
  try {
    if (process.argv.length > 3) throw new Error("Provide one preview origin.");
    const count = await verifyHost(process.argv[2]);
    console.log(`Verified ${count} preview files and privacy headers.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
