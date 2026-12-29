// Operator-only. Never loaded by the SDK, production site or standalone app.
import { request } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { assessMainnet, mainnetUpgrades } from "../packages/core/src/upgrades.ts";

const nu8 = mainnetUpgrades.find((upgrade) => upgrade.name === "NU8");

const [port, mode] = process.argv.slice(2);
if (
  !port ||
  !/^\d{1,5}$/.test(port) ||
  Number(port) < 1 ||
  Number(port) > 65535 ||
  (mode !== undefined && mode !== "--once") ||
  process.argv.length > 4
) {
  console.error("Usage: node scripts/monitor.mjs <local Zebra RPC port> [--once]");
  process.exit(1);
}
function height(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff;
}
async function chainInfo() {
  // A direct loopback connection avoids environment proxies and never follows redirects.
  const response = await new Promise((resolve, reject) => {
    const rpc = request(
      {
        hostname: "127.0.0.1",
        port: Number(port),
        agent: false,
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(6000),
      },
      resolve,
    );
    rpc.on("error", reject);
    rpc.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getblockchaininfo", params: [] }));
  });
  try {
    const type = response.headers["content-type"]?.split(";")[0].trim().toLowerCase();
    if (response.statusCode !== 200 || type !== "application/json") throw Error();
    const chunks = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.byteLength;
      if (size > 64 * 1024) throw Error();
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally {
    response.destroy();
  }
}
async function sample() {
  const { result, error, id } = await chainInfo();
  if (error || id !== 1 || !["main", "mainnet"].includes(result.chain) || !height(result.blocks))
    throw Error();
  const branch = result.consensus?.chaintip;
  const comparison = assessMainnet(
    result.blocks,
    typeof branch === "string" && /^(?:0x)?[0-9a-f]{8}$/i.test(branch) ? branch : undefined,
  );
  return {
    observedAt: new Date().toISOString(),
    network: "mainnet",
    localHeight: result.blocks,
    estimatedHeight: height(result.estimatedheight) ? result.estimatedheight : null,
    atOrAboveNu8: result.blocks >= nu8.height,
    referenceUpgrade: comparison.reference?.name ?? null,
    branchComparison: comparison.comparison,
  };
}
for (;;) {
  try {
    console.log(JSON.stringify(await sample()));
  } catch {
    console.error("No valid mainnet observation. Check your local Zebra node and RPC port.");
    if (mode === "--once") process.exitCode = 1;
  }
  if (mode === "--once") break;
  await delay(30000);
}
