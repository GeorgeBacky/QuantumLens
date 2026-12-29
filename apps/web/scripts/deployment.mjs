import { createReadStream } from "node:fs";
import { lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { maxSnapshotBytes, readSnapshot } from "../lib/network.ts";

const headers = new URL("../public/_headers", import.meta.url);
const summary = "network/summary.json";
const routes = [
  "",
  "developers",
  "guide",
  "inspector",
  "migration",
  "network",
  "privacy",
  "readiness",
  "simulator",
  "wallet",
  "_not-found",
];

export class StageError extends Error {}

async function listFiles(source) {
  const files = new Set();
  async function visit(prefix) {
    for (const entry of await readdir(join(source, prefix), { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (entry.isDirectory()) await visit(`${path}/`);
      else if (!entry.isFile()) throw new StageError("Links and special files cannot be staged.");
      else if (!/^network\/summary\.json\.\d+\.tmp$/.test(path)) files.add(path);
    }
  }
  if (!(await lstat(source)).isDirectory()) throw new StageError("Expected a build directory.");
  await visit("");
  return files;
}

export async function publishedSnapshot(source) {
  const path = join(source, summary);
  if (!(await lstat(join(source, "network"))).isDirectory() || !(await lstat(path)).isFile())
    throw new StageError("Expected a regular network summary.");
  // The range is inclusive. Read at most one byte past the dashboard limit.
  const bytes = await buffer(createReadStream(path, { end: maxSnapshotBytes }));
  if (bytes.length > maxSnapshotBytes) throw new StageError("Network summary too large.");
  try {
    return readSnapshot(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } catch {
    throw new StageError("Invalid network summary.");
  }
}

// Only known page outputs and assets reachable from those pages belong in a release.
// Check the generated names as well as the references, without executing build code.
export async function collectSite(source, { includeSnapshot = true } = {}) {
  const remaining = await listFiles(source);
  const expected = new Set([
    "_headers",
    "404.html",
    "404/index.html",
    "icon.svg",
    "jsqr-license.txt",
    "QuantumLens.html",
    "SHA256SUMS.txt",
    "zcash.webp",
  ]);
  // Next flattens POSIX separators to dots but preserves Windows subdirectories.
  // Choose one layout for the entire build. Mixed or duplicate segments must fail.
  const separator = remaining.has("developers/__next.developers.__PAGE__.txt") ? "." : "/";
  for (const route of routes) {
    const prefix = route ? `${route}/` : "";
    expected.add(`${prefix}index.html`);
    expected.add(`${prefix}index.txt`);
    expected.add(`${prefix}__next._tree.txt`);
    expected.add(
      route ? `${prefix}__next.${route}${separator}__PAGE__.txt` : "__next.__PAGE__.txt",
    );
  }
  const files = new Map();
  // Set iteration visits new entries, including chunks imported by other chunks.
  for (const path of expected) {
    if (!remaining.delete(path)) throw new StageError(`Missing required export file ${path}`);
    const bytes = await readFile(join(source, path));
    if (!bytes.length) throw new StageError(`Empty export file ${path}`);
    if (path === "_headers" && !bytes.equals(await readFile(headers)))
      throw new StageError("Exported _headers differ from the reviewed rules.");
    files.set(path, bytes);
    if (path === "__next._tree.txt") {
      const id = bytes.toString("utf8").match(/"b":"([\w-]{21})"/)?.[1];
      if (!id) throw new StageError("Missing Next.js build ID.");
      for (const name of ["_buildManifest", "_clientMiddlewareManifest", "_ssgManifest"])
        expected.add(`_next/static/${id}/${name}.js`);
    }
    if (path === "QuantumLens.html" || !/\.(html|js|css)$/.test(path)) continue;
    const text = bytes.toString("utf8");
    for (const [, chunk] of text.matchAll(
      /["'](?:\/_next\/)?static\/chunks\/((?:turbopack-)?[a-z0-9_-]{13}\.(?:js|css))["']/g,
    ))
      expected.add(`_next/static/chunks/${chunk}`);
    for (const [, icon] of text.matchAll(/\/icon\.svg\?(icon\.[a-z0-9_-]{13}\.svg)"/g))
      expected.add(`_next/static/media/${icon}`);
    for (const [, font] of text.matchAll(
      /\.\.\/media\/((?:geist[\w-]*|instrument-sans)\.[a-z0-9_-]{13}\.woff2)/g,
    ))
      expected.add(`_next/static/media/${font}`);
  }
  const bundled = remaining.delete(summary);
  if (remaining.size) throw new StageError("Unexpected files in the export. Review the build.");
  const data = bundled && includeSnapshot ? JSON.stringify(await publishedSnapshot(source)) : null;
  return { files, data };
}
