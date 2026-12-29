import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { assessWallet, encodeWalletSummary, parseWalletSummary } from "@quantumlens/core";

// Synthetic fixture only. Do not log, save or transmit real wallet flags.
const text = await readFile(new URL("./example.qlens.json", import.meta.url), "utf8");
const sample = parseWalletSummary(text);
assert.ok(sample);
assert.deepEqual(parseWalletSummary(encodeWalletSummary(sample)), sample);
const report = assessWallet(sample);
assert.equal(report.status, "reviewed");
assert.deepEqual(
  report.examples.map((item) => item.amount),
  ["inferable", "inferable", "hidden"],
);
assert.equal(assessWallet({ ...sample, syncComplete: null }).status, "syncRequired");
console.log("Synthetic pool review passed. The v1 summary round-trips locally.");
