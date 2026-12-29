import assert from "node:assert/strict";
import { recommendPayment, recommendWalletPayment } from "@quantumlens/core";

// Fixed alternatives for one fictional payment. Only the wallet can verify
// recipient identity, accepted receivers, amounts, fees and available funds.
const direct = { inputs: ["ironwood"], recipients: ["ironwood"], change: [] };
const crossing = { ...direct, inputs: ["sapling"] };
const shielding = { ...direct, inputs: ["transparent"] };
const payout = { ...direct, recipients: ["transparent"] };
const incomplete = { ...direct, inputs: ["unknown"] };
const restricted = { ...direct, recipients: ["orchard"] };

// Only log synthetic examples. Clear the comparison on any change to a real draft.
for (const [options, expected, pick] of [
  [[crossing, direct], "recommended", 1],
  [[shielding, payout], "tradeoff", null],
  [[crossing, { ...direct, inputs: ["orchard"] }], "tie", null],
  [[incomplete, direct], "incomplete", null],
  [[direct, restricted], "insufficient", null],
  // The restricted plan still occupies index 1. Compare indices 0 and 2.
  [[crossing, restricted, direct], "recommended", 2],
]) {
  const result = recommendPayment(options);
  assert.equal(result.decision, expected);
  assert.equal(result.recommendedIndex, pick);
  console.log(`\n${result.decision} · ${result.message}`);
  for (const [i, report] of result.assessments.entries()) {
    const row = report.recipients[0];
    const label = i === result.recommendedIndex ? " (suggested)" : "";
    console.log(
      `  Option ${i + 1}${label} · ${options[i].inputs[0]} → ${options[i].recipients[0]}`,
    );
    console.log(
      report.status === "modeled"
        ? `    Sender ${report.sender} · Recipient ${row.address} · Amount ${row.amount}`
        : `    Review ${report.status}`,
    );
  }
}

// The indexed API checks the same local payment rows before passing pool lists
// to the engine. A ready comparison can still have no recommendation.
const plans = [crossing, direct].map(({ inputs, recipients }) => ({
  network: "mainnet",
  steps: [
    {
      kind: "payment",
      inputs,
      payments: [{ index: 42, pool: recipients[0] }],
      displayOrder: [42],
      change: [],
    },
  ],
}));
const wallet = recommendWalletPayment(plans);
assert.equal(wallet.kind, "ready");
assert.deepEqual(wallet.recommendation, recommendPayment([crossing, direct]));
assert.deepEqual(wallet.recommendation.comparisons[0].rightAdvantages, [
  { field: "recipientAmount", index: 0 },
]);
