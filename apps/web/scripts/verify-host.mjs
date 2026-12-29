import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readSnapshot } from "../lib/network.ts";
import { collectSite, StageError } from "./deployment.mjs";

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
const offline = "/QuantumLens.html";
const checksum = "/SHA256SUMS.txt";
const summary = "/network/summary.json";
const types = {
  ".css": ["text/css"],
  ".html": ["text/html"],
  ".ico": ["image/x-icon", "image/vnd.microsoft.icon"],
  ".js": ["text/javascript", "application/javascript"],
  ".png": ["image/png"],
  ".svg": ["image/svg+xml"],
  ".txt": ["text/plain"],
  ".webp": ["image/webp"],
  ".woff2": ["font/woff2"],
};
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

// Derive URLs only from regular files in the local build. Never follow links or
// interpret deployment rules, encoded path segments, or a collector's temporary file.
async function localInventory(directory) {
  const paths = [];
  async function visit(parent) {
    const entries = await readdir(join(directory, parent), { withFileTypes: true }).catch(() => {
      throw new Error("Cannot read local export. Run pnpm build first.");
    });
    for (const entry of entries) {
      const path = `${parent}/${entry.name}`;
      requireCheck(/^[\w~-][\w~.-]*$/.test(entry.name), "Unexpected local export name");
      if (entry.isDirectory()) {
        await visit(path);
        continue;
      }
      requireCheck(entry.isFile(), "Unexpected local export entry");
      if (path === "/_headers" || /^\/network\/summary\.json\.\d+\.tmp$/.test(path)) continue;
      requireCheck(path === summary || types[extname(path)], "Unsupported local export file type");
      paths.push(path.replace(/\/index\.html$/, "/"));
    }
  }
  await visit("");
  // Keep the required pages and checksum checks even if the build is incomplete.
  return new Set([...pages, offline, checksum, ...paths.sort()]);
}

// Only known deployment paths may leave this machine. Freeze the reviewed list
// and its bytes together so a later directory change cannot add a request.
async function reviewedExport(directory) {
  try {
    const { files, data } = await collectSite(directory);
    const paths = new Set([...pages, offline, checksum]);
    for (const name of files.keys()) {
      if (name !== "_headers") paths.add(`/${name}`.replace(/\/index\.html$/, "/"));
    }
    if (data) paths.add(summary);
    return { paths, files };
  } catch (error) {
    if (error instanceof StageError) throw error;
    throw new Error("Cannot verify the local deployment inventory.");
  }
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
  const allowed =
    path === summary ? ["application/json"] : types[path.endsWith("/") ? ".html" : extname(path)];
  requireCheck(allowed.includes(type), "wrong Content-Type");
  requireCheck(
    headers.get("cache-control")?.toLowerCase().split(/,\s*/).includes("no-store"),
    "expected no-store",
  );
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

// A publisher can replace this document independently of the static build.
async function checkSummary(body) {
  const chunks = [];
  let size = 0;
  for await (const chunk of body) {
    size += chunk.byteLength;
    requireCheck(size <= 64 * 1024, "network summary too large");
    chunks.push(chunk);
  }
  try {
    readSnapshot(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } catch {
    throw new CheckError("invalid network summary");
  }
}

async function compareResponse(request, url, path, expected) {
  const response = await request(url, {
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  try {
    requireCheck(response.status === 200, "unexpected HTTP status");
    checkHeaders(path, response.headers);
    requireCheck(response.body, "missing response body");
    if (path === summary) {
      await checkSummary(response.body);
      return;
    }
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

/** Return the static file count. Check the summary separately if the export includes it. */
export async function verifyHost(
  base = "http://127.0.0.1:3000/",
  { directory = output, request = fetch } = {},
) {
  const host = origin(base);
  const reviewed = host.startsWith("https:") ? await reviewedExport(directory) : null;
  const files = reviewed?.paths ?? (await localInventory(directory));
  const scripts = new Set(
    [...files].filter((path) => /^\/_next\/static\/chunks\/[\w.-]+\.js$/.test(path)),
  );
  if (!scripts.size) throw new Error("Missing local JavaScript assets. Run pnpm build first.");
  let expectedSum;
  let count = 0;
  for (const path of files) {
    try {
      if (path === summary) {
        await compareResponse(request, host + path, path);
        continue;
      }
      const target = (path.endsWith("/") ? `${path}index.html` : path).slice(1);
      const bytes = reviewed
        ? reviewed.files.get(target)
        : await readFile(join(directory, target)).catch(() => null);
      requireCheck(bytes, "missing local build file");
      if (path.endsWith("/") || path.endsWith(".html")) checkDocument(path, bytes, scripts);
      if (path === offline) expectedSum = `${digest(bytes, "hex")}  QuantumLens.html\n`;
      if (path === checksum)
        requireCheck(bytes.toString("utf8") === expectedSum, "offline checksum mismatch");
      await compareResponse(request, host + path, path, bytes);
      count++;
    } catch (error) {
      // Transport errors can contain private hostnames, redirect locations or response text.
      const reason = error instanceof CheckError ? error.message : "request failed or redirected";
      throw new Error(`${path} failed verification (${reason})`);
    }
  }
  return count;
}

if (import.meta.main) {
  try {
    if (process.argv.length > 3) throw new Error("Provide one preview origin.");
    const count = await verifyHost(process.argv[2]);
    console.log(`Verified ${count} static preview files and privacy headers.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
