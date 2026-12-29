import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { createPreviewServer } from "../apps/web/scripts/serve.mjs";
import { verifyHost, verifyPreview } from "../apps/web/scripts/verify-host.mjs";
import { loadFixture } from "./preview-fixture.mjs";

const paths = [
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
const script = "/_next/static/chunks/sample.js";
const offline = "/QuantumLens.html";
const sums = "/SHA256SUMS.txt";
const summary = "/network/summary.json";
const style = "/_next/static/chunks/sample.css";
const font = "/_next/static/media/sample.woff2";
const manifest = "/_next/static/build-id/_buildManifest.js";
const data = "/guide/__next.guide/__PAGE__.txt";
const digest = (body, encoding) => createHash("sha256").update(body).digest(encoding);
const assets = {
  [script]: "void 1;",
  [style]: "body { color: black }",
  [font]: Buffer.from([0, 0xff, 0x80]),
  [manifest]: "void 2;",
  [data]: "route data",
  "/icon.svg": "<svg/>",
  "/zcash.webp": Buffer.from([0, 1, 2]),
  "/jsqr-license.txt": "license",
  "/404.html": documentFor("/404.html"),
  "/_not-found/": documentFor("/_not-found/"),
};

function documentFor(route) {
  const inline = "void 0;";
  const local = route === offline;
  const connect = route === "/network/" ? "'self'" : "'none'";
  const source = local ? "" : "'self' ";
  const policy = `default-src 'none'; base-uri 'none'; form-action 'none'; connect-src ${connect}; script-src ${source}'wasm-unsafe-eval' 'sha256-${digest(inline, "base64")}'; worker-src blob:`;
  const external = local ? "" : `<script src="${script}"></script>`;
  return `<head><meta http-equiv="Content-Security-Policy" content="${policy}"></head><body>${route}${external}<script>${inline}</script></body>`;
}

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "quantumlens-preview-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  async function save(route, body) {
    const path = join(directory, route.endsWith("/") ? `${route}index.html` : route);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
  }
  for (const route of paths) await save(route, documentFor(route));
  for (const [route, body] of Object.entries(assets)) await save(route, body);
  await save("/_headers", "deployment rules");
  await save("/network/summary.json.123.tmp", "incomplete publication");
  await save(offline, documentFor(offline));
  await save(sums, `${digest(documentFor(offline), "hex")}  QuantumLens.html\n`);
  const server = await createPreviewServer({ directory, loadSite: loadFixture });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/`;
  const verify = async (request) => verifyPreview(base, await loadFixture(directory), request);
  const withChange = (target, change) =>
    verify(async (url, init) => {
      const actual = await fetch(url, init);
      if (new URL(url).pathname !== target) return actual;
      const headers = new Headers(actual.headers);
      if (change.header) {
        if (change.value) headers.set(change.header, change.value);
        else headers.delete(change.header);
      }
      if (change.body !== undefined) await actual.body.cancel();
      return new Response(change.body ?? actual.body, { headers, status: change.status ?? 200 });
    });
  return { base, server, directory, verify, save, withChange };
}

test("the loopback preview serves the canonical export without credentials or live data", async (t) => {
  const { base, server, verify } = await fixture(t);
  const seen = [];
  server.on("request", (req) =>
    seen.push([req.method, req.url, req.headers.cookie, req.headers.referer]),
  );
  const expected = [...paths, offline, sums, ...Object.keys(assets).sort()];
  assert.equal(await verify(), expected.length);
  assert.deepEqual(
    seen,
    expected.map((path) => ["GET", path, undefined, undefined]),
  );
  const response = await fetch(new URL(summary, base));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(await response.json(), null);
});

test("preloaded bytes can only be compared on loopback", async () => {
  let requests = 0;
  assert.throws(
    () => verifyPreview("https://preview.invalid", { files: new Map() }, () => requests++),
    /loopback/i,
  );
  assert.equal(requests, 0);
});

test("discovering extra files cannot replace a required page or script chunk", async (t) => {
  const { directory, verify } = await fixture(t);
  await rm(join(directory, "index.html"));
  await assert.rejects(verify(), /missing local build file/i);
  await rm(join(directory, script));
  await assert.rejects(verify(), /missing local JavaScript assets/i);
});

test("unsafe preview targets are rejected without fetching or logging the address", async () => {
  let calls = 0;
  for (const address of [
    "http://private-example.invalid/",
    "https://private-example.invalid/preview/",
    "https://private-example.invalid/?test",
    "https://private-example.invalid/#test",
    "https://user@private-example.invalid/",
    "file:///private-example",
    "private-example",
  ]) {
    await assert.rejects(
      verifyHost(address, {
        request: () => {
          calls++;
        },
      }),
      (error) => {
        assert.match(error.message, /origin/i);
        assert.doesNotMatch(error.message, /private-example/);
        return true;
      },
    );
  }
  assert.equal(calls, 0);
});

test("the checker never follows a redirect or echoes a transport error", async (t) => {
  const { directory, verify } = await fixture(t);
  const requests = [];
  const redirect = createServer((req, res) => {
    requests.push(req.url);
    if (req.url === "/") res.writeHead(302, { Location: "/private-example" });
    res.end();
  });
  redirect.listen(0, "127.0.0.1");
  await once(redirect, "listening");
  t.after(() => redirect.close());
  await assert.rejects(
    verifyPreview(`http://127.0.0.1:${redirect.address().port}`, await loadFixture(directory)),
    /redirect/i,
  );
  assert.deepEqual(requests, ["/"]);
  await assert.rejects(
    verify(() => {
      throw new Error("private-example");
    }),
    (error) => {
      assert.match(error.message, /request failed/i);
      assert.doesNotMatch(error.message, /private-example/);
      return true;
    },
  );
});

test("the checker fails closed on redirection, host rewrites and missing privacy protections", async (t) => {
  const { withChange } = await fixture(t);
  for (const [target, change, reason] of [
    ["/", { status: 404 }, /status/i],
    ["/", { header: "Set-Cookie", value: "private-example" }, /cookie/i],
    ["/", { header: "Referrer-Policy", value: "origin" }, /referrer/i],
    ["/", { header: "X-Frame-Options", value: "SAMEORIGIN" }, /frame/i],
    ["/", { header: "Content-Security-Policy", value: "frame-ancestors *" }, /frame/i],
    ["/", { header: "X-Content-Type-Options" }, /nosniff/i],
    ["/", { header: "Cache-Control", value: "public" }, /no-store/i],
    ["/", { header: "Cross-Origin-Resource-Policy", value: "cross-origin" }, /same-origin/i],
    ["/", { header: "Permissions-Policy", value: "camera=()" }, /permissions/i],
    ["/", { header: "Content-Type", value: "text/plain" }, /content-type/i],
    [
      "/simulator/",
      { body: `${documentFor("/simulator/")}<script>private-example</script>` },
      /bytes/i,
    ],
    [script, { body: "void 2;" }, /bytes/i],
    [script, { header: "Cache-Control" }, /no-store/i],
    [style, { body: "body { color: red }" }, /bytes/i],
    [style, { header: "Content-Type", value: "text/html" }, /content-type/i],
    [style, { header: "Referrer-Policy" }, /referrer/i],
    [font, { body: Buffer.from([0, 0xff, 0x81]) }, /bytes/i],
    [font, { header: "Content-Type", value: "text/plain" }, /content-type/i],
    [font, { header: "Cross-Origin-Resource-Policy" }, /same-origin/i],
    [manifest, { body: "void 3;" }, /bytes/i],
    [data, { body: "route" }, /bytes/i],
    ["/icon.svg", { status: 404 }, /status/i],
    ["/icon.svg", { header: "Set-Cookie", value: "private-example" }, /cookie/i],
    ["/zcash.webp", { body: Buffer.from([0, 1, 2, 3]) }, /bytes/i],
    ["/404.html", { header: "X-Frame-Options" }, /frame/i],
    [offline, { body: documentFor(offline).slice(1) }, /bytes/i],
    [sums, { body: "private-example" }, /bytes/i],
  ]) {
    await assert.rejects(withChange(target, change), (error) => {
      assert.match(error.message, reason);
      assert.doesNotMatch(error.message, /private-example/);
      return true;
    });
  }
});

test("deployment rejects unreviewed host telemetry and automatic navigation", async (t) => {
  const { withChange } = await fixture(t);
  for (const [header, value] of [
    ["NEL", '{"report_to":"example","max_age":60}'],
    ["Report-To", '{"group":"example"}'],
    ["Reporting-Endpoints", 'example="https://reports.invalid/"'],
    ["Content-Security-Policy", "frame-ancestors 'none'; report-uri /reports"],
    ["Content-Security-Policy-Report-Only", "default-src 'self'; report-to example"],
    ["Link", "</new.css>; rel=preload; as=style"],
    ["Refresh", "0; url=/other/"],
    ["Speculation-Rules", '"/rules.json"'],
    ["Accept-CH", "Sec-CH-UA-Platform-Version"],
    ["Critical-CH", "Sec-CH-UA-Platform-Version"],
  ]) {
    await assert.rejects(withChange("/", { header, value }), /unreviewed|reporting/i, header);
  }
});

test("local assets cannot gain extra CSP destinations in a reviewed build", async (t) => {
  const { save, verify } = await fixture(t);
  for (const rule of [
    "img-src https:",
    "font-src *",
    "style-src https:",
    "script-src-elem 'unsafe-inline'",
    "object-src 'self'",
    "report-to example",
  ]) {
    await save("/", documentFor("/").replace("worker-src blob:", `worker-src blob:; ${rule}`));
    await assert.rejects(verify(), /csp/i, rule);
  }
});

test("a published summary may change but must match the dashboard schema and headers", async (t) => {
  const { save, withChange, base } = await fixture(t);
  const snapshot = {
    observedAt: Date.now(),
    delayed: false,
    height: 3725000,
    transactions24h: null,
    blocks24h: null,
    pending: null,
    total: 17000000,
    shielded: 4000000,
    pools: { ironwood: 3500000, sapling: 230000, orchard: 260000, sprout: 10000 },
    deltas: { ironwood: null, sapling: null, orchard: null, sprout: null, shielded: null },
    days: [],
    blocks: [],
  };
  await save(summary, JSON.stringify(snapshot));
  const updated = JSON.stringify({ ...snapshot, height: snapshot.height + 1 });
  await save(summary, updated.padEnd(65536));
  assert.equal((await fetch(new URL(summary, base))).status, 200);
  await save(summary, updated.padEnd(65537));
  assert.equal((await fetch(new URL(summary, base))).status, 503);
  await save(summary, JSON.stringify(snapshot));
  assert.equal(
    await withChange(summary, { body: updated }),
    paths.length + Object.keys(assets).length + 2,
  );
  for (const [change, reason] of [
    [{ status: 503 }, /status/i],
    [{ header: "Content-Type", value: "text/plain" }, /content-type/i],
    [{ header: "Cache-Control", value: "public" }, /no-store/i],
    [{ body: "private-example" }, /invalid network summary/i],
    [
      { body: JSON.stringify({ ...snapshot, address: "private-example" }) },
      /invalid network summary/i,
    ],
    [{ body: " ".repeat(65536) + updated }, /too large/i],
  ]) {
    await assert.rejects(withChange(summary, change), (error) => {
      assert.match(error.message, reason);
      assert.doesNotMatch(error.message, /private-example/);
      return true;
    });
  }
});

test("matching local and hosted bytes still require isolation, inline hashes and an accurate checksum", async (t) => {
  const { save, verify } = await fixture(t);
  for (const [path, from, to] of [
    ["/", "connect-src 'none'", "connect-src 'self'"],
    ["/network/", "connect-src 'self'", "connect-src *"],
    ["/_not-found/", "connect-src 'none'", "connect-src 'self'"],
    [offline, "connect-src 'none'", "connect-src 'self'"],
    ["/", "void 0;", "void 2;"],
    ["/", script, manifest],
    ["/", script, "https://private-example.invalid/app.js"],
  ]) {
    await save(path, documentFor(path).replace(from, to));
    await assert.rejects(verify(), /policy|script|csp/i);
    await save(path, documentFor(path));
  }
  await save(sums, `${"0".repeat(64)}  QuantumLens.html\n`);
  await assert.rejects(verify(), /checksum/i);
});
