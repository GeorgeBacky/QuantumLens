import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { createPreviewServer } from "../apps/web/scripts/serve.mjs";
import { verifyHost } from "../apps/web/scripts/verify-host.mjs";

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
const digest = (body, encoding) => createHash("sha256").update(body).digest(encoding);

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
  await save(script, "void 1;");
  await save(offline, documentFor(offline));
  await save(sums, `${digest(documentFor(offline), "hex")}  QuantumLens.html\n`);
  const server = await createPreviewServer({ directory });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/`;
  const verify = (request) => verifyHost(base, { directory, request });
  return { base, server, directory, verify, save };
}

test("the loopback preview serves the canonical export without credentials or live data", async (t) => {
  const { base, server, verify } = await fixture(t);
  const seen = [];
  server.on("request", (req) =>
    seen.push([req.method, req.url, req.headers.cookie, req.headers.referer]),
  );
  const expected = [...paths, script, offline, sums].sort();
  assert.equal(await verify(), expected.length);
  assert.deepEqual(
    seen.sort((a, b) => (a[1] < b[1] ? -1 : 1)),
    expected.map((path) => ["GET", path, undefined, undefined]),
  );
  const summary = await fetch(new URL("/network/summary.json", base));
  assert.equal(summary.status, 503);
  assert.equal(summary.headers.get("referrer-policy"), "no-referrer");
  assert.equal(summary.headers.get("x-frame-options"), "DENY");
  assert.equal(await summary.json(), null);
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
    verifyHost(`http://127.0.0.1:${redirect.address().port}`, { directory }),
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
  const { verify } = await fixture(t);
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
    [offline, { body: documentFor(offline).slice(1) }, /bytes/i],
    [sums, { body: "private-example" }, /bytes/i],
  ]) {
    await assert.rejects(
      verify(async (url, init) => {
        const actual = await fetch(url, init);
        if (new URL(url).pathname !== target) return actual;
        const headers = new Headers(actual.headers);
        if (change.header) {
          if (change.value) headers.set(change.header, change.value);
          else headers.delete(change.header);
        }
        if (change.body) await actual.body.cancel();
        return new Response(change.body ?? actual.body, { headers, status: change.status ?? 200 });
      }),
      (error) => {
        assert.match(error.message, reason);
        assert.doesNotMatch(error.message, /private-example/);
        return true;
      },
    );
  }
});

test("matching local and hosted bytes still require isolation, inline hashes and an accurate checksum", async (t) => {
  const { save, verify } = await fixture(t);
  for (const [path, from, to] of [
    ["/", "connect-src 'none'", "connect-src 'self'"],
    ["/network/", "connect-src 'self'", "connect-src *"],
    [offline, "connect-src 'none'", "connect-src 'self'"],
    ["/", "void 0;", "void 2;"],
    ["/", script, "https://private-example.invalid/app.js"],
  ]) {
    await save(path, documentFor(path).replace(from, to));
    await assert.rejects(verify(), /policy|script|csp/i);
    await save(path, documentFor(path));
  }
  await save(sums, `${"0".repeat(64)}  QuantumLens.html\n`);
  await assert.rejects(verify(), /checksum/i);
});
