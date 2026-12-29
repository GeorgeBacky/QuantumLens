import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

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
  const server = await createPreviewServer({ directory });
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
  const server = await createPreviewServer({ directory });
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
