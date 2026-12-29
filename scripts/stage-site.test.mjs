import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { createPreviewServer } from "../apps/web/scripts/serve.mjs";
import { verifyHost } from "../apps/web/scripts/verify-host.mjs";
import { stageSite } from "./stage-site.mjs";

const summary = "network/summary.json";
const main = "_next/static/chunks/0abcdefghijkm.js";
const lazy = "_next/static/chunks/44p6ua0ixaf6w.js";
const css = "_next/static/chunks/2abcdefghijkm.css";
const build = "abcdefghijklmnopqrstu";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

function documentFor(route) {
  const offline = route === "offline";
  const connect = route === "network" ? "'self'" : "'none'";
  const policy = `default-src 'none'; base-uri 'none'; form-action 'none'; connect-src ${connect}; script-src ${offline ? "" : "'self' "}'wasm-unsafe-eval'; worker-src blob:`;
  const assets = `<link href="/icon.svg?icon.3abcdefghijkm.svg"><link href="/${css}"><script src="/${main}"></script>`;
  return `<head><meta http-equiv="Content-Security-Policy" content="${policy}">${offline ? "" : assets}</head>`;
}

async function fixture(t, separator = "/") {
  const parent = await realpath(tmpdir());
  const root = await mkdtemp(join(parent, "quantumlens-stage-"));
  t.after(async () => {
    if ((await realpath(root)) === root && dirname(root) === parent)
      await rm(root, { recursive: true });
  });
  const source = join(root, "out");
  const destination = join(root, "dist");
  async function save(path, bytes) {
    const target = join(source, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
  }
  for (const route of [
    "",
    "simulator",
    "guide",
    "wallet",
    "readiness",
    "migration",
    "inspector",
    "privacy",
    "developers",
    "network",
    "_not-found",
  ]) {
    const dir = route ? `${route}/` : "";
    await save(`${dir}index.html`, documentFor(route));
    await save(`${dir}index.txt`, "index");
    await save(`${dir}__next._tree.txt`, `0:{"b":"${build}"}`);
    const segment = route ? `${dir}__next.${route}${separator}__PAGE__.txt` : "__next.__PAGE__.txt";
    await save(segment, "data");
  }
  await save("404.html", documentFor("404"));
  await save("404/index.html", documentFor("404"));
  await save("_headers", await readFile(new URL("../apps/web/public/_headers", import.meta.url)));
  await save("zcash.webp", Buffer.from([255, 0, 128]));
  await save("jsqr-license.txt", "license");
  await save("icon.svg", "<svg/>");
  await save("_next/static/media/icon.3abcdefghijkm.svg", "<svg/>");
  await save("_next/static/media/instrument-sans.0abcdefghijkm.woff2", "font");
  await save(css, "@font-face{src:url(../media/instrument-sans.0abcdefghijkm.woff2)}");
  await save(main, `load("${lazy.slice("_next/".length)}")`);
  await save(lazy, "void 0;");
  for (const name of ["_buildManifest", "_clientMiddlewareManifest", "_ssgManifest"])
    await save(`_next/static/${build}/${name}.js`, "void 0;");
  const offline = documentFor("offline");
  await save("QuantumLens.html", offline);
  await save("SHA256SUMS.txt", `${digest(offline)}  QuantumLens.html\n`);
  return { source, destination, save, stage: () => stageSite({ source, destination }) };
}

test("staging creates distinct runs with a reproducible static inventory and optional public data", async (t) => {
  const { save, stage } = await fixture(t);
  await save(`${summary}.123.tmp`, "incomplete");
  const first = await stage();
  assert.equal(first.bundled, false);
  assert.equal(first.verified, 59);
  assert.equal(first.hashed, 60);
  await assert.rejects(readFile(join(first.run, "site", summary)), { code: "ENOENT" });
  await assert.rejects(readFile(join(first.run, "site", `${summary}.123.tmp`)), { code: "ENOENT" });
  const data = {
    observedAt: Date.now(),
    delayed: true,
    height: 3725001,
    transactions24h: null,
    blocks24h: null,
    pending: null,
    total: 17,
    shielded: 4,
    pools: { ironwood: 4, sapling: 0, orchard: 0, sprout: 0 },
    deltas: { ironwood: null, sapling: null, orchard: null, sprout: null, shielded: null },
    days: [],
    blocks: [],
  };
  await save(summary, JSON.stringify(data, null, 2));
  const second = await stage();
  assert.notEqual(first.run, second.run);
  assert.equal(second.bundled, true);
  assert.equal(await readFile(join(second.run, "site", summary), "utf8"), JSON.stringify(data));
  const inventory = await readFile(join(first.run, "site.sha256"), "utf8");
  assert.equal(await readFile(join(second.run, "site.sha256"), "utf8"), inventory);
  assert.doesNotMatch(inventory, /summary\.json|\.tmp|site\.sha256/);
  const paths = [];
  for (const line of inventory.trimEnd().split("\n")) {
    const [sha, path] = line.split("  ");
    assert.match(path, /^site\/[\w./-]+$/);
    assert.equal(digest(await readFile(join(first.run, path))), sha);
    paths.push(path);
  }
  assert.equal(paths.length, first.hashed);
  assert.deepEqual(paths, [...new Set(paths)].sort());
  assert.ok(paths.includes("site/_headers"));
  assert.ok(paths.includes(`site/${lazy}`));
});

test("POSIX page segments are staged exactly once and cannot mix with Windows paths", async (t) => {
  const { source, stage, save } = await fixture(t, ".");
  const result = await stage();
  const inventory = await readFile(join(result.run, "site.sha256"), "utf8");
  assert.equal(result.hashed, 60);
  assert.ok(inventory.includes("  site/guide/__next.guide.__PAGE__.txt\n"));
  const flat = "guide/__next.guide.__PAGE__.txt";
  await save("guide/__next.guide/__PAGE__.txt", "duplicate");
  await assert.rejects(stage(), /unexpected files/i);
  await rm(join(source, flat));
  await assert.rejects(stage(), /missing required export file/i);
});

test("unrelated files, unreferenced chunks and links never enter a deployment", async (t) => {
  const { source, destination, stage, save } = await fixture(t);
  for (const path of [
    "wallet.qlens.json",
    "wallet/seed.txt",
    "guide/__next.guide/notes.txt",
    "guide/__next.guide.__PAGE__.txt",
    "guide/__next.guide.notes.txt",
    "visitor.log",
    ".env",
    `${main}.map`,
    "_next/static/chunks/analytics.js",
    "_next/static/chunks/3abcdefghijkm.js",
    `_next/static/${build}/_otherManifest.js`,
  ]) {
    await save(path, "private-example");
    await assert.rejects(stage(), /unexpected files/i);
    await rm(join(source, path));
  }
  await symlink(join(source, "wallet"), join(source, "linked"), "junction");
  await assert.rejects(stage(), /links/i);
  await assert.rejects(readdir(destination), { code: "ENOENT" });
});

test("invalid or oversized snapshots, missing lazy assets and changed header rules fail before staging", async (t) => {
  const { source, destination, stage, save } = await fixture(t);
  await save(summary, '{"address":"private-example"}');
  await assert.rejects(stage(), /invalid network summary/i);
  await save(summary, " ".repeat(65537));
  await assert.rejects(stage(), /too large/i);
  await rm(join(source, summary));
  await rm(join(source, lazy));
  await assert.rejects(stage(), /missing required export file/i);
  await save(lazy, "void 0;");
  await save("_headers", "arbitrary rules");
  await assert.rejects(stage(), /reviewed rules/i);
  await rm(join(source, "_headers"));
  await assert.rejects(stage(), /missing required export file/i);
  await assert.rejects(readdir(destination), { code: "ENOENT" });
});

test("the production preview serves only its reviewed static inventory", async (t) => {
  const { source: directory, save } = await fixture(t);
  const server = await createPreviewServer({ directory });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(`${base}/inspector/`)).status, 200);
  await save("wallet/notes.txt", "fictional notes");
  assert.equal((await fetch(`${base}/wallet/`)).status, 503);
  assert.equal((await fetch(`${base}/wallet/notes.txt`)).status, 404);
  await assert.rejects(createPreviewServer({ directory }), /unexpected files/i);
});

test("the HTTPS checker requests only the reviewed site even if a file appears during verification", async (t) => {
  const { source: directory, save, stage } = await fixture(t);
  const { run } = await stage();
  const server = await createPreviewServer({ directory: join(run, "site") });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const paths = [];
  const request = async (url, init) => {
    const { pathname, origin } = new URL(url);
    assert.equal(origin, "https://preview.invalid");
    if (!paths.length) await save("wallet/private-note.txt", "example");
    paths.push(pathname);
    return fetch(`http://127.0.0.1:${server.address().port}${pathname}`, init);
  };
  assert.equal(await verifyHost("https://preview.invalid", { directory, request }), 59);
  assert.equal(paths.length, 59);
  assert.ok(!paths.includes("/wallet/private-note.txt"));
});

test("custom loopback builds use the release inventory before any requests", async (t) => {
  const { source: directory, save } = await fixture(t);
  let requests = 0;
  const check = () => verifyHost("http://127.0.0.1:3000", { directory, request: () => requests++ });
  for (const path of ["notes.txt", ".private-example.css", "private-example%23.css", "other.bin"]) {
    await save(path, "unexpected");
    await assert.rejects(check(), /unexpected files/i);
    await rm(join(directory, path));
  }
  await symlink(join(directory, "guide"), join(directory, "linked"), "junction");
  await assert.rejects(check(), /links/i);
  assert.equal(requests, 0);
});

test("the HTTPS verifier checks the deployment inventory before using any filenames", async (t) => {
  const { source: directory, save } = await fixture(t);
  let requests = 0;
  const request = async () => {
    requests++;
    throw new Error("No outbound requests in this test");
  };
  await save("wallet/private-note.txt", "example");
  await assert.rejects(
    verifyHost("https://preview.invalid", { directory, request }),
    /unexpected files/i,
  );
  assert.equal(requests, 0);
});

test("a failed loopback check leaves a previous release intact", async (t) => {
  const { stage, destination, save } = await fixture(t);
  const previous = await stage();
  const before = await readdir(destination);
  const checksum = await readFile(join(previous.run, "site.sha256"));
  await save("SHA256SUMS.txt", "changed");
  await assert.rejects(stage(), /preview failed verification/i);
  assert.deepEqual(await readdir(destination), before);
  assert.deepEqual(await readFile(join(previous.run, "site.sha256")), checksum);
});
