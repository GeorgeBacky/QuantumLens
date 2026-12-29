import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { loadFixture } from "./preview-fixture.mjs";

const now = Date.parse("2026-12-28T18:35:00Z");
const iso = new Date(now).toISOString();
const good = { ok: true, stale: false, fetchedAt: iso };
function summary() {
  return {
    generatedAt: iso,
    sources: { network: good, pools: good, flows: good, poolDeltas: good },
    network: {
      height: 3725000,
      tx24h: 8100,
      blocks24h: 3401,
      mempoolCount: 0,
      subversion: "private-extra",
    },
    supply: { total: 17000000 },
    pools: {
      shieldedTotal: 4000000,
      ironwood: 3500000,
      sapling: 230000,
      orchard: 260000,
      sprout: 10000,
      deltas: { ironwood: { d1: -0.01 }, shielded: { d1: 0 } },
    },
    recentBlocks: [
      {
        height: 3725001,
        timestampMs: now - 42000,
        txCount: 2,
        sizeBytes: 2048,
        txid: "do-not-copy",
      },
    ],
    flows: {
      daily: [
        { date: "2026-12-27", shield: 540, deshield: 310, extra: "do-not-copy" },
        { date: "2026-12-28", shield: 99, deshield: 20 },
      ],
    },
    mempool: { recent: [{ address: "do-not-copy" }] },
  };
}
async function adapter() {
  const path = resolve("apps/web/scripts/network.mjs");
  assert.ok(existsSync(path), "The server needs a public summary collector");
  return import(pathToFileURL(path).href);
}
test("direct navigation after a rebuild serves the new page assets without a home visit", async (t) => {
  const { createPreviewServer } = await import("../apps/web/scripts/serve.mjs");
  const directory = await mkdtemp(resolve(tmpdir(), "ql-page-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(resolve(directory, "inspector"));
  await writeFile(resolve(directory, "index.html"), "example");
  await writeFile(resolve(directory, "inspector/index.html"), "first");
  const server = await createPreviewServer({ directory, loadSite: loadFixture });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  await writeFile(resolve(directory, "second.css"), "body{}");
  await writeFile(resolve(directory, "inspector/index.html"), "second");
  await writeFile(resolve(directory, "summary.json.111.tmp"), "unpublished");
  assert.equal(await (await fetch(`${base}/inspector/`)).text(), "second");
  const css = await fetch(`${base}/second.css`);
  assert.equal(css.status, 200);
  assert.equal(await css.text(), "body{}");
  assert.equal((await fetch(`${base}/summary.json.111.tmp`)).status, 404);
});
test("the static preview reads new validated snapshots published after startup", async (t) => {
  const { createPreviewServer } = await import("../apps/web/scripts/serve.mjs");
  const { normalize } = await adapter();
  const directory = await mkdtemp(resolve(tmpdir(), "ql-snapshot-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(resolve(directory, "network"));
  await writeFile(resolve(directory, "index.html"), "example");
  const server = await createPreviewServer({ directory, loadSite: loadFixture });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const endpoint = `http://127.0.0.1:${server.address().port}/network/summary.json`;
  const path = resolve(directory, "network/summary.json");
  assert.equal((await fetch(endpoint)).status, 503);
  const data = normalize(summary(), now);
  await writeFile(path, JSON.stringify(data));
  assert.deepEqual(await (await fetch(endpoint)).json(), data);
  await writeFile(path, "{}");
  assert.equal((await fetch(endpoint)).status, 503);
});
test("a single fixed source yields a minimal public summary without wallet or transaction fields", async () => {
  const { fetchNetwork } = await adapter();
  const sent = [];
  const result = await fetchNetwork(async (url, init) => {
    sent.push({ url, init });
    return Response.json(summary());
  }, now);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "https://zecstats.org/api/zec/summary");
  assert.equal(sent[0].init.redirect, "error");
  assert.equal(sent[0].init.credentials, "omit");
  assert.equal(sent[0].init.referrerPolicy, "no-referrer");
  assert.equal(sent[0].init.body, undefined);
  assert.ok(sent[0].init.signal instanceof AbortSignal);
  assert.deepEqual(Object.keys(sent[0].init.headers), ["user-agent"]);
  assert.equal(result.height, 3725001);
  assert.equal(result.pending, 0);
  assert.equal(result.observedAt, now);
  assert.equal(result.delayed, false);
  assert.equal(result.shielded, 4000000);
  assert.deepEqual(result.days, [{ date: "2026-12-27", incoming: 540, outgoing: 310 }]);
  assert.deepEqual(result.blocks, [
    { height: 3725001, time: now - 42000, transactions: 2, bytes: 2048 },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /do-not-copy|private-extra|txid|address|subversion/);
});
test("the collector rejects partial, malformed and oversized responses without raw errors", async () => {
  const { fetchNetwork } = await adapter();
  const json = { "content-type": "application/json; charset=utf-8" };
  const candidate = JSON.stringify(summary());
  for (const response of [
    new Response(candidate, { status: 206, headers: json }),
    new Response(candidate, { headers: { "content-type": "application/json-other" } }),
    new Response("private-example", { headers: json }),
    new Response(" ".repeat(4 * 1024 * 1024) + candidate, { headers: json }),
  ]) {
    await assert.rejects(
      fetchNetwork(async () => response, now),
      {
        message: "Network source unavailable",
      },
    );
    assert.equal(response.bodyUsed, true);
  }
  await assert.rejects(
    fetchNetwork(async () => {
      throw new Error("private-example");
    }, now),
    { message: "Network source unavailable" },
  );
  const valid = await fetchNetwork(async () => new Response(candidate, { headers: json }), now);
  assert.equal(valid.height, 3725001);
});
test("the dashboard bounds decoded bytes and rejects partial data before trusting a snapshot", async () => {
  const { normalize } = await adapter();
  const { maxSnapshotBytes, readSnapshotResponse } = await import("../apps/web/lib/network.ts");
  assert.equal(maxSnapshotBytes, 64 * 1024);
  const data = normalize(summary(), now);
  const text = JSON.stringify(data).padEnd(maxSnapshotBytes);
  for (const type of ["application/json; charset=utf-8", "text/plain"]) {
    const response = new Response(text, { headers: { "content-type": type } });
    assert.deepEqual(await readSnapshotResponse(response, now), data);
  }
  let cancelled = false;
  const oversized = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(text));
        controller.enqueue(new TextEncoder().encode(" "));
      },
      cancel() {
        cancelled = true;
      },
    }),
    { headers: { "content-type": "application/json", "content-length": "1" } },
  );
  await assert.rejects(readSnapshotResponse(oversized, now));
  assert.equal(cancelled, true);
  for (const response of [
    Response.json(data, { status: 206 }),
    new Response(text, { headers: { "content-type": "text/html" } }),
    Response.json({ ...data, "private-example": true }),
  ]) {
    await assert.rejects(readSnapshotResponse(response, now), (error) => {
      assert.doesNotMatch(error.message, /private-example/);
      return true;
    });
  }
});
test("the initial cache validates and copies only a public snapshot before serving reads", async () => {
  const { normalize, createCollector } = await adapter();
  let calls = 0;
  const create = (initial) =>
    createCollector(
      () => calls++,
      () => now,
      initial,
    );
  const data = normalize(summary(), now);
  const collector = create(data);
  data.pools.extra = "private-example";
  assert.doesNotMatch(JSON.stringify(collector.current()), /private-example|extra/);
  assert.throws(() => create({ ...data, "private-example": true }), /invalid network summary/i);
  assert.equal(calls, 0);
});
function runCollector(args, mock, env = {}) {
  // Replace fetch before loading the command. No provider request or output file.
  return spawnSync(
    process.execPath,
    [
      "--import",
      `data:text/javascript,${encodeURIComponent(mock)}`,
      "apps/web/scripts/network.mjs",
      ...args,
    ],
    { encoding: "utf8", timeout: 5000, env: { ...process.env, ...env } },
  );
}
test("operator command errors omit upstream messages and unrequested arguments", () => {
  const mock = 'globalThis.fetch = async () => { throw new Error("private-example") }';
  for (const args of [[], ["--unexpected"]]) {
    const result = runCollector(args, mock);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, args.length ? /usage/i : /could not update/i);
    assert.doesNotMatch(result.stderr, /private-example|--unexpected|file:|node:|\.mjs:\d/);
  }
});
test("a publisher tied to an unavailable preview stops before contacting its data source", () => {
  const mock = `globalThis.fetch = async (url, init) => {
    if (url !== "http://127.0.0.1:3100/network/" || init.method !== "HEAD" ||
        init.credentials !== "omit" || init.referrerPolicy !== "no-referrer" ||
        init.redirect !== "error" || init.body || !init.signal) process.exit(2);
    return new Response(null, {status: 503});
  }`;
  const watch = (port) => runCollector(["--watch"], mock, { QUANTUMLENS_PREVIEW_PORT: port });
  assert.equal(watch("0").status, 1);
  assert.equal(watch("65536").status, 1);
  assert.equal(watch("3100").status, 0);
});
test("stale provenance and missing counts cannot become fresh readings or zeroes", async () => {
  const { normalize } = await adapter();
  const d = summary();
  d.network.mempoolCount = null;
  d.sources.network = { ...good, stale: true };
  d.sources.flows = { ...good, ok: false };
  d.sources.poolDeltas = { ...good, stale: true };
  const out = normalize(d, now);
  assert.equal(out.pending, null);
  assert.equal(out.delayed, true);
  assert.deepEqual(out.days, []);
  assert.equal(out.deltas.ironwood, null);
  const lag = summary();
  lag.sources.pools = { ...good, fetchedAt: new Date(now - 900000).toISOString() };
  assert.equal(normalize(lag, now).observedAt, now - 900000);
});
test("the node tip and Sapling observations are independent of promotional labels and projections", async () => {
  const { normalize } = await adapter();
  const data = summary();
  data.upgrade = {
    upgrade: "NU7",
    branchId: "77190ad9",
    tip: { height: 3725000, observedAt: iso, hash: "private-extra" },
    node: { chaintipBranch: "42e13092", nextBlockBranch: "private-extra" },
  };
  data.saplingExit = {
    asOf: iso,
    projections: [{ label: "private-extra" }],
    series: [
      { day: "2026-09-28", zec: 2000 },
      { day: "2026-09-29", zec: 1500 },
      { day: "2026-12-27", zec: 1200, extra: "private-extra" },
      { day: "2026-12-27", zec: 1212 },
      { day: "2026-12-28", zec: 1000 },
      { day: "2026-12-26", zec: -9 },
      { day: "2026-11-31", zec: 1 },
    ],
  };
  const result = normalize(data, now);
  assert.deepEqual(result.tip, { height: 3725000, branch: "42E13092", observedAt: now });
  assert.deepEqual(result.saplingHistory, [
    { date: "2026-09-29", balance: 1500 },
    { date: "2026-12-27", balance: 1200 },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /private-extra|77190ad9|NU7|projections/);
  data.upgrade.node.chaintipBranch = "bad-id";
  assert.equal(normalize(data, now).tip, null);
  data.upgrade.node.chaintipBranch = "77190ad9";
  data.upgrade.tip.observedAt = new Date(now - 600000).toISOString();
  data.saplingExit.series = "bad";
  const missing = normalize(data, now);
  assert.equal(missing.tip, null);
  assert.deepEqual(missing.saplingHistory, []);
  assert.equal(missing.height, 3725001);
});
test("the browser contract rejects added identifiers, duplicate history and unrelated tip heights", async () => {
  const { normalize } = await adapter();
  const { readSnapshot } = await import("../apps/web/lib/network.ts");
  const data = normalize(summary(), now);
  const tip = { height: data.height, branch: "42E13092", observedAt: now };
  const row = { date: "2026-12-27", balance: 1 };
  const valid = { ...data, tip, saplingHistory: [row] };
  assert.deepEqual(readSnapshot(valid, now), valid);
  for (const change of [
    { tip: { ...tip, hash: "do-not-copy" } },
    { tip: { ...tip, height: data.height - 1000 } },
    { tip: { ...tip, branch: "unchecked" } },
    { saplingHistory: [row, row] },
    { saplingHistory: [{ ...row, date: "2026-12-28" }] },
    { saplingHistory: [{ ...row, txid: "do-not-copy" }] },
  ])
    assert.throws(() => readSnapshot({ ...valid, ...change }, now));
});
test("bad heights, inconsistent pool totals and future source clocks are rejected", async () => {
  const { normalize } = await adapter();
  for (const corrupt of [
    (d) => {
      d.network.height = -1;
    },
    (d) => {
      d.network.height = "bad";
    },
    (d) => {
      d.pools.ironwood = 0;
    },
    (d) => {
      d.supply.total = 0;
    },
    (d) => {
      d.generatedAt = new Date(now + 3600000).toISOString();
    },
    (d) => {
      d.generatedAt = [iso];
    },
    (d) => {
      d.sources.network = null;
    },
  ]) {
    const d = summary();
    corrupt(d);
    assert.throws(() => normalize(d, now));
  }
});
test("collector refuses to replace a newer snapshot after errors, rate limits or upstream regression", async () => {
  const { createCollector } = await adapter();
  let response = Response.json(summary());
  const collector = createCollector(
    async () => response,
    () => now,
  );
  await collector.update();
  assert.equal(collector.current().height, 3725001);
  response = new Response("busy", { status: 429, headers: { "retry-after": "600" } });
  assert.ok((await collector.update()) >= 600000);
  assert.equal(collector.current().delayed, true);
  const older = summary();
  older.generatedAt = new Date(now - 120000).toISOString();
  older.network.height = 3724999;
  older.recentBlocks = [];
  response = Response.json(older);
  await collector.update();
  assert.equal(collector.current().height, 3725001);
  response = Response.json(summary());
  await collector.update();
  assert.equal(collector.current().delayed, false);
});
