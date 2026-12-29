import { mkdir, readFile, writeFile } from "node:fs/promises";
import {
  inspectPaymentOptions,
  parseWalletSummary,
  simulateTransaction,
  walletSummaryMaxBytes,
} from "@quantumlens/core";
import { build } from "esbuild";

// Inline both the worker and its WASM. A blob worker inherits the page's
// connect-src restriction and starts even with the network disconnected.
const { outputFiles } = await build({
  entryPoints: ["lib/analysis.worker.ts"],
  bundle: true,
  format: "iife",
  write: false,
  target: "es2022",
  minify: true,
  legalComments: "none",
});
const initial = simulateTransaction({ from: "shielded", to: "transparent", amount: "1.50" });
const shielded = simulateTransaction({ from: "shielded", to: "shielded", amount: initial.amount });
const shielding = simulateTransaction({
  from: "transparent",
  to: "shielded",
  amount: initial.amount,
});
const publicPayment = simulateTransaction({
  from: "transparent",
  to: "transparent",
  amount: initial.amount,
});
await mkdir("generated", { recursive: true });
// Both downloads and the in-page demo use the SDK's public, synthetic fixture.
const sample = parseWalletSummary(
  await readFile("../../packages/core/examples/example.qlens.json", "utf8"),
);
if (!sample) throw new Error("Missing wallet example");
await writeFile(
  "generated/wallet-example.ts",
  `import type {WalletSummary} from "@quantumlens/core";\nexport const walletExample: WalletSummary = ${JSON.stringify(sample)};\nexport const maxBytes=${walletSummaryMaxBytes};\n`,
);
// Use a zcash_address test vector. Only the decoded example goes into the UI.
const inspected = inspectPaymentOptions(
  "u1pg2aaph7jp8rpf6yhsza25722sg5fcn3vaca6ze27hqjw7jvvhhuxkpcg0ge9xh6drsgdkda8qjq5chpehkcpxf87rnjryjqwymdheptpvnljqqrjqzjwkc2ma6hcq666kgwfytxwac8eyex6ndgr6ezte66706e3vaqrd25dzvzkc69kw0jgywtd0cmq52q5lkw6uh7hyvzjse8ksx",
);
if (inspected?.options.length !== 2) throw new Error("Missing address example");
await writeFile(
  "generated/inspection-example.ts",
  `import type { AddressInspection } from "@quantumlens/core";\nexport const inspectionExample: AddressInspection = ${JSON.stringify(inspected)};\n`,
);
// Landing page previews use the SDK at build time, without shipping the worker.
await writeFile(
  "generated/examples.ts",
  `export const examples = ${JSON.stringify({ transparent: initial, shielded, shielding, publicPayment })} as const;\n`,
);
await writeFile(
  "generated/worker.ts",
  `export const source:string=${JSON.stringify(outputFiles[0].text)};\n`,
);
