// Operator-only. Never loaded by the SDK, production site or standalone app.
import { setTimeout as delay } from "node:timers/promises";
import { assessMainnet, mainnetUpgrades } from "../packages/core/src/upgrades.ts";

const nu8 = mainnetUpgrades.find((upgrade) => upgrade.name === "NU8");

const [port, mode] = process.argv.slice(2);
if (
  !port ||
  !/^\d{1,5}$/.test(port) ||
  Number(port) < 1 ||
  Number(port) > 65535 ||
  (mode && mode !== "--once")
) {
  console.error("Usage: node scripts/monitor.mjs <local Zebra RPC port> [--once]");
  process.exit(1);
}
function height(value) {
  return Number.isSafeInteger(value) && value >= 0;
}
async function sample() {
  const response = await fetch(`http://127.0.0.1:${Number(port)}/`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getblockchaininfo", params: [] }),
    signal: AbortSignal.timeout(6000),
    redirect: "error",
  });
  if (!response.ok) throw Error();
  const { result, error, id } = await response.json();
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
