import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const revision = "56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d";
const upstream = `https://raw.githubusercontent.com/hhanh00/zkool2/${revision}/`;
const hashes = {
  mod: "2c3254db9c011f58990fed62d361d22dc7a3213b3eb08910c55ce9a4e1a16e6d",
  plan: "b56ebab3ddc4d551f328be59bf2e21b2a91114acd2ab264d8d1ea9182757679e",
  pool: "e575123738814ff6ef58b60af96a9ac0acedd5b46262e3760dcf0f26c06baec0",
  fee: "da5e2104b9d60820a43d4f1e50b421b0308e9d8005ca2baedfa303cfad5c55fe",
  solve: "7c9eccc850735b48b7820fc6496a26f68c87c67e6bff14135234dbdcd239d27d",
};

async function download(path) {
  const response = await fetch(upstream + path, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Cannot fetch ${path} (HTTP ${response.status})`);
  return response.text();
}

async function source(name) {
  const path = `rust/src/pay/${name}.rs`;
  const checkout = process.argv[2];
  const raw = checkout ? await readFile(join(checkout, path), "utf8") : await download(path);
  const content = raw.replaceAll("\r\n", "\n");
  if (createHash("sha256").update(content).digest("hex") !== hashes[name]) {
    throw new Error(`Unexpected ${path} for Zkool ${revision}`);
  }
  const lines = content.split("\n");
  // Inclusive upstream line numbers. Never take slices from unverified source.
  return (first, last) => lines.slice(first - 1, last).join("\n");
}

const [model, plan, pool, fee, solve] = await Promise.all(
  ["mod", "plan", "pool", "fee", "solve"].map(source),
);
const target = new URL("target/trial/", import.meta.url);
await mkdir(target, { recursive: true });
const save = (name, ...parts) => writeFile(new URL(name, target), `${parts.join("\n")}\n`);

// Keep only the relevant declarations and methods, before any database or address code.
await save("model.rs", model(31, 49), model(87, 112));
await save(
  "plan.rs",
  plan(268, 284),
  plan(301, 313),
  plan(365, 387),
  plan(405, 407),
  plan(425, 427),
);
await save("pool.rs", pool(11, 76), "}");
await save("fee.rs", fee(18, 18), fee(144, 277));
// Exclude the module-level docs, tracing import and Zkool's own tests.
await save("solve.rs", solve(13, 15), solve(19, 966));
// Use the planner's selection markers, totals, change, active pools and final struct.
await save("finish.rs", "{", plan(924, 931), plan(1013, 1015), plan(1033, 1062));
await copyFile(new URL("LICENSE.zkool", import.meta.url), new URL("LICENSE.zkool", target));

// Use the live SDK source, dependencies and lockfile, in a separate Cargo workspace.
const sdk = new URL("../../crates/quantum-core/Cargo.toml", import.meta.url);
const manifest = await readFile(sdk, "utf8");
await save(
  "Cargo.toml",
  manifest.replace("[lib]", '[lib]\npath = "../../../../crates/quantum-core/src/lib.rs"'),
  '[workspace]\n\n[[example]]\nname = "zkool"\npath = "../../trial.rs"',
);
await copyFile(new URL("../../Cargo.lock", import.meta.url), new URL("Cargo.lock", target));
console.log(`Prepared the local Zkool planning trial at ${revision}.`);
