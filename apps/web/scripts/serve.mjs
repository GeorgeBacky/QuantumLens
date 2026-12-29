import { glob, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, relative, sep } from "node:path";
import { readSnapshot } from "../lib/network.ts";
import { startFeed } from "./network.mjs";

// Serve only files enumerated inside the static export. No request logs.
const files = new Map();
async function refresh() {
  for await (const path of glob("out/**/*.*")) {
    files.set(`/${relative("out", path).split(sep).join("/")}`, path);
  }
}
await refresh();
if (!files.has("/index.html")) throw new Error("Run pnpm build first.");
const endpoint = "/network/summary.json";
let initial = null;
try {
  initial = readSnapshot(JSON.parse(await readFile("out/network/summary.json", "utf8")));
} catch {
  // A missing or malformed snapshot must never disable the private tools.
}
const live = process.argv.includes("--live");
const snapshot = live ? startFeed(initial) : () => initial;
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};
const port = Number(process.env.PORT ?? 3000);
createServer(async (req, res) => {
  try {
    const url = decodeURIComponent(req.url.split("?")[0]);
    if (url === endpoint) {
      if (!["GET", "HEAD"].includes(req.method) || req.url !== endpoint)
        return res.writeHead(400).end();
      const current = snapshot();
      return res
        .writeHead(current ? 200 : 503, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Cross-Origin-Resource-Policy": "same-origin",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
        })
        .end(JSON.stringify(current));
    }
    if (url === "/") await refresh();
    const file = files.get(url) ?? files.get(`${url.replace(/\/$/, "")}/index.html`);
    if (!file || !["GET", "HEAD"].includes(req.method)) return res.writeHead(404).end();
    const content = await readFile(file);
    res.writeHead(200, {
      "Content-Type": types[extname(file)] ?? "text/plain",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Cache-Control": "no-store",
    });
    res.end(content);
  } catch {
    res.writeHead(400).end();
  }
}).listen(port, "127.0.0.1", () => console.log(`QuantumLens on http://127.0.0.1:${port}`));
