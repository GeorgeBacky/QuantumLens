import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { maxAge, readBoundedJson, readSnapshot, utcDay } from "../lib/network.ts";

const source = "https://zecstats.org/api/zec/summary";
const interval = 120000;
const ready = (info) => info?.ok === true && info.stale === false;
const seen = (iso, now) => {
  const value = typeof iso === "string" ? Date.parse(iso) : NaN;
  if (!Number.isFinite(value) || value > now + 60000) throw new Error("Invalid observation time");
  return value;
};
const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
const change = (v) => (Number.isFinite(v) && Math.abs(v) <= 21000000 ? v : null);

// The provider's upgrade name and branchId describe its NU7 tracker.
// Only compare the observed tip branch at the corresponding tip height.
function tipReading(upgrade, height, observedAt, now) {
  const id = upgrade?.node?.chaintipBranch;
  const tip = upgrade?.tip;
  const stamp = typeof tip?.observedAt === "string" ? Date.parse(tip.observedAt) : NaN;
  if (
    typeof id !== "string" ||
    !/^(?:0x)?[0-9a-f]{8}$/i.test(id) ||
    !Number.isSafeInteger(tip?.height) ||
    tip.height < 1 ||
    tip.height > 0xffffffff ||
    Math.abs(tip.height - height) > 100 ||
    !Number.isFinite(stamp) ||
    stamp > now + 60000 ||
    Math.abs(stamp - observedAt) > maxAge ||
    now - stamp > maxAge
  )
    return null;
  return { height: tip.height, branch: id.slice(-8).toUpperCase(), observedAt: stamp };
}

function saplingReadings(series, observedAt) {
  if (!Array.isArray(series)) return [];
  const end = Math.floor(observedAt / utcDay) * utcDay;
  const readings = new Map();
  for (const row of series.slice(-100)) {
    const date = row?.day;
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || readings.has(date))
      continue;
    const day = Date.parse(date);
    if (
      !Number.isFinite(day) ||
      day >= end ||
      day < end - 90 * utcDay ||
      new Date(day).toISOString().slice(0, 10) !== date ||
      !Number.isFinite(row.zec) ||
      row.zec < 0 ||
      row.zec > 21000000
    )
      continue;
    readings.set(date, { date, balance: row.zec });
  }
  return [...readings.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function normalize(raw, now = Date.now()) {
  const { pools, network, supply, sources } = raw;
  const observedAt = Math.min(
    seen(raw.generatedAt, now),
    seen(sources.network.fetchedAt, now),
    seen(sources.pools.fetchedAt, now),
  );
  if (!Number.isSafeInteger(network.height) || network.height <= 0)
    throw new Error("No usable network height");
  const blocks = [];
  const unique = new Set();
  for (const b of (raw.recentBlocks ?? []).slice(0, 30)) {
    if (
      !b ||
      !Number.isSafeInteger(b.height) ||
      Math.abs(b.height - network.height) > 100 ||
      unique.has(b.height) ||
      !Number.isSafeInteger(b.timestampMs) ||
      Math.abs(b.timestampMs - observedAt) > 7200000
    )
      continue;
    unique.add(b.height);
    blocks.push({
      height: b.height,
      time: b.timestampMs,
      transactions: count(b.txCount),
      bytes: count(b.sizeBytes),
    });
  }
  blocks.sort((a, b) => b.height - a.height);
  const today = new Date(observedAt).toISOString().slice(0, 10);
  const days = [];
  if (ready(sources.flows)) {
    const dates = new Set();
    for (const row of (raw.flows?.daily ?? []).slice(-35)) {
      if (
        !row ||
        typeof row.date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
        row.date >= today ||
        dates.has(row.date) ||
        !Number.isFinite(row.shield) ||
        !Number.isFinite(row.deshield) ||
        row.shield < 0 ||
        row.deshield < 0
      )
        continue;
      dates.add(row.date);
      days.push({ date: row.date, incoming: row.shield, outgoing: row.deshield });
    }
    days.sort((a, b) => a.date.localeCompare(b.date));
  }
  const daily = (key) => (ready(sources.poolDeltas) ? change(pools.deltas?.[key]?.d1) : null);
  const height = Math.max(network.height, blocks[0]?.height ?? 0);
  return readSnapshot(
    {
      observedAt,
      delayed: !ready(sources.network) || !ready(sources.pools),
      height,
      tip: ready(sources.network) ? tipReading(raw.upgrade, height, observedAt, now) : null,
      saplingHistory: saplingReadings(raw.saplingExit?.series, observedAt),
      transactions24h: count(network.tx24h),
      blocks24h: count(network.blocks24h),
      pending: count(network.mempoolCount),
      total: supply.total,
      shielded: pools.shieldedTotal,
      pools: {
        ironwood: pools.ironwood,
        sapling: pools.sapling,
        orchard: pools.orchard,
        sprout: pools.sprout,
      },
      deltas: {
        ironwood: daily("ironwood"),
        sapling: daily("sapling"),
        orchard: daily("orchard"),
        sprout: daily("sprout"),
        shielded: daily("shielded"),
      },
      days: days.slice(-30),
      blocks: blocks.slice(0, 15),
    },
    now,
  );
}

export async function fetchNetwork(request = fetch, now = Date.now()) {
  let wait = 0;
  try {
    const response = await request(source, {
      headers: { "user-agent": "QuantumLens/0.2 (Zcash Network Dashboard)" },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    const retry = response.headers.get("retry-after");
    if (response.status !== 200 && retry)
      wait = Number.isFinite(+retry) ? Number(retry) * 1000 : Date.parse(retry) - now;
    return normalize(await readBoundedJson(response, 4 * 1024 * 1024), now);
  } catch {
    const error = new Error("Network source unavailable");
    if (Number.isFinite(wait) && wait > 0) error.wait = wait;
    throw error;
  }
}

// Refreshes run on the server clock. A visitor can only read the cache.
// Deliberately allow height changes during chain reorganizations.
export function createCollector(request = fetch, clock = Date.now, initial = null) {
  let cached = initial === null ? null : readSnapshot(initial, clock());
  let failures = 0;
  async function update() {
    try {
      const next = await fetchNetwork(request, clock());
      if (cached && next.observedAt < cached.observedAt) throw new Error("Outdated response");
      cached = next;
      failures = 0;
      return interval;
    } catch (error) {
      if (cached) cached = { ...cached, delayed: true };
      failures = Math.min(4, failures + 1);
      return Math.max(interval * 2 ** failures, Math.min(86400000, error?.wait || 0));
    }
  }
  return { current: () => cached, update };
}

export function startFeed(initial) {
  const feed = createCollector(fetch, Date.now, initial);
  async function tick() {
    const delay = await feed.update();
    setTimeout(tick, delay).unref();
  }
  void tick();
  return feed.current;
}

async function publish(target, data) {
  await mkdir(dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(data));
  await rename(temp, target);
}

// For static hosts, publish a small JSON file independently of page views.
async function main(args) {
  if (args.length > 1 || (args.length === 1 && args[0] !== "--watch")) {
    console.error("Usage: node scripts/network.mjs [--watch]");
    process.exitCode = 1;
    return;
  }
  if (!args.length) {
    const data = await fetchNetwork();
    await publish(resolve("public/network/summary.json"), data);
    console.log(
      "ZecStats.org mainnet summary",
      new Date(data.observedAt).toISOString(),
      data.height,
    );
  } else {
    const feed = createCollector();
    const preview = process.env.QUANTUMLENS_PREVIEW_PORT;
    if (
      preview !== undefined &&
      (!/^\d{1,5}$/.test(preview) || Number(preview) < 1 || Number(preview) > 65535)
    )
      throw new Error("Invalid preview port");
    for (;;) {
      // An optional local preview owns the lifetime of this helper.
      if (preview) {
        try {
          const response = await fetch(`http://127.0.0.1:${Number(preview)}/network/`, {
            method: "HEAD",
            credentials: "omit",
            referrerPolicy: "no-referrer",
            redirect: "error",
            signal: AbortSignal.timeout(5000),
          });
          if (!response.ok) break;
        } catch {
          break;
        }
      }
      const wait = await feed.update();
      const data = feed.current();
      if (data) {
        await publish(resolve("public/network/summary.json"), data);
        await publish(resolve("out/network/summary.json"), data);
      }
      await delay(wait);
    }
  }
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch {
    console.error(
      "Could not update the public network summary. Check the source and output directory.",
    );
    process.exitCode = 1;
  }
}
