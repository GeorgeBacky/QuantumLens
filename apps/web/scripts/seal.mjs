import { createHash } from "node:crypto";
import { glob, readFile, writeFile } from "node:fs/promises";

// Authorize only the actual inline Next.js bootstrap scripts in this build.
// Applying the policy to the artifact also protects plain static hosting.
for await (const path of glob("out/**/*.html")) {
  const html = await readFile(path, "utf8");
  const hashes = new Set();
  for (const [, script] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (script) hashes.add(`'sha256-${createHash("sha256").update(script).digest("base64")}'`);
  }
  const policy = [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    path.replaceAll("\\", "/") === "out/network/index.html"
      ? "connect-src 'self'"
      : "connect-src 'none'",
    `script-src 'self' 'wasm-unsafe-eval' ${[...hashes].join(" ")}`,
    "worker-src blob:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data:",
  ].join("; ");
  if (!html.includes("<head>")) throw new Error("Missing HTML head");
  await writeFile(
    path,
    html.replace("<head>", `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`),
  );
}
