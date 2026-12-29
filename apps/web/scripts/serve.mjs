import { createServer } from "node:http";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { collectSite, publishedSnapshot } from "./deployment.mjs";
import { startFeed } from "./network.mjs";

const output = fileURLToPath(new URL("../out", import.meta.url));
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

// Keep reviewed bytes together. A rebuild must pass the inventory check before
// its files become visible, and the mutable summary is always read separately.
export async function createPreviewServer({
  directory = output,
  live = false,
  loadSite = collectSite,
} = {}) {
  let files;
  async function refresh() {
    const site = await loadSite(directory, { includeSnapshot: false });
    const next = new Map();
    for (const [path, bytes] of site.files) {
      if (types[extname(path)]) next.set(`/${path}`, bytes);
    }
    files = next;
  }
  await refresh();
  if (!files.has("/index.html")) throw new Error("Run pnpm build first.");
  // The static collector publishes independently. A page request reads the local file only.
  const localSnapshot = () => publishedSnapshot(directory).catch(() => null);
  const snapshot = live ? startFeed(await localSnapshot()) : localSnapshot;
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
      if (!["GET", "HEAD"].includes(req.method)) return res.writeHead(404).end();
      // Any page can be the first entry after a rebuild changes the chunk names.
      const index = `${url.replace(/\/$/, "")}/index.html`;
      if (files.has(index) || (url.endsWith(".html") && files.has(url))) {
        try {
          await refresh();
        } catch {
          return res.writeHead(503).end();
        }
      }
      const file = files.has(url) ? url : index;
      const content = files.get(file);
      if (!content) return res.writeHead(404).end();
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
