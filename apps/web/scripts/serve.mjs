import { glob, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readSnapshot } from "../lib/network.ts";
import { startFeed } from "./network.mjs";

const output = fileURLToPath(new URL("../out/", import.meta.url));
const endpoint = "/network/summary.json";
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
const headers = {
  // The HTTP framing rule supplements each page's embedded build-specific CSP.
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cache-Control": "no-store",
};

// Serve only files enumerated inside the static export. No request logs.
export async function createPreviewServer({ directory = output, live = false } = {}) {
  const files = new Map();
  async function refresh() {
    for await (const path of glob("**/*.*", { cwd: directory })) {
      files.set(`/${path.split(sep).join("/")}`, join(directory, path));
    }
  }
  await refresh();
  if (!files.has("/index.html")) throw new Error("Run pnpm build first.");
  async function publishedSnapshot() {
    try {
      return readSnapshot(
        JSON.parse(await readFile(join(directory, "network/summary.json"), "utf8")),
      );
    } catch {
      return null;
    }
  }
  // The static collector publishes independently. A page request reads the local file only.
  const snapshot = live ? startFeed(await publishedSnapshot()) : publishedSnapshot;
  return createServer(async (req, res) => {
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    try {
      const url = decodeURIComponent(req.url.split("?")[0]);
      if (url === endpoint) {
        if (!["GET", "HEAD"].includes(req.method) || req.url !== endpoint)
          return res.writeHead(400).end();
        const current = await snapshot();
        return res
          .writeHead(current ? 200 : 503, {
            "Content-Type": "application/json; charset=utf-8",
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
      });
      res.end(content);
    } catch {
      res.writeHead(400).end();
    }
  });
}

if (import.meta.main) {
  const server = await createPreviewServer({ live: process.argv.includes("--live") });
  server.listen(Number(process.env.PORT ?? 3000), "127.0.0.1", () => {
    console.log(`QuantumLens on http://127.0.0.1:${server.address().port}`);
  });
}
