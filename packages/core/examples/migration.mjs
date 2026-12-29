import assert from "node:assert/strict";
import { simulateMigration } from "@quantumlens/core";

// Fictional balances only. The debit includes the fee.
const input = {
  source: "sapling",
  sourceBalance: "1.00",
  ironwoodBalance: "1.50",
  amount: "1.00",
  logicalActions: 4,
};
const result = simulateMigration(input);
assert.equal(result.kind, "simulated");
assert.equal(result.fee, "0.00004");
assert.equal(result.credited, "0.99996");
assert.deepEqual(result.after, { source: "0.00", ironwood: "2.49996" });
assert.deepEqual(result.visibility, {
  sender: "hidden",
  recipient: "hidden",
  amount: "inferable",
  fee: "public",
});

assert.deepEqual(simulateMigration({ ...input, amount: "0.00004" }), {
  kind: "invalid",
  reason: "fee",
});
