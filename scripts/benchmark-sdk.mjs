// In-memory synthetic proposals only. No wallet access, files, network or telemetry.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { assessProposal, recommendPayment, reviewPayment } from "../packages/core/dist/index.js";

const pools = [
  "ironwood",
  "orchard",
  "sapling",
  "transparent",
  "pqTransparent",
  "shielded",
  "unknown",
];
const publicPool = (pool) => pool === "transparent" || pool === "pqTransparent";
const direct = { inputs: ["ironwood"], recipients: ["ironwood"], change: [] };
const crossing = { ...direct, inputs: ["sapling"] };
const missing = { ...direct, change: ["unknown"] };

// Check every source, destination and single change category plus no change.
// Moving unknown data into a comparison must never mint a recommendation.
const counts = { modeled: 0, partial: 0, restricted: 0 };
for (const source of pools) {
  for (const recipient of pools) {
    for (const change of [[], ...pools.map((pool) => [pool])]) {
      const plan = { inputs: [source], recipients: [recipient], change };
      const { assessment, notices } = reviewPayment(plan);
      assert.deepEqual(assessment, assessProposal(plan));
      const { status, sender, recipients, fee } = assessment;
      counts[status]++;
      assert.equal(fee, "public");
      if (publicPool(source)) assert.equal(sender, "public");
      if (publicPool(recipient)) assert.equal(recipients[0].address, "public");
      if (status === "restricted") {
        assert.deepEqual(
          notices.map((n) => n.code),
          ["restrictedPlan"],
        );
      } else {
        assert.equal(notices.at(-1).code, "publicFee");
        if (publicPool(recipient)) assert.equal(recipients[0].amount, "public");
      }
      const result = recommendPayment([plan, missing]);
      assert.equal(result.decision, "incomplete");
      assert.equal(result.recommendedIndex, null);
      assert.deepEqual(result.shortlist, []);
      assert.deepEqual(result.comparisons, []);
    }
  }
}

assert.deepEqual(counts, { modeled: 53, partial: 210, restricted: 129 });

const limit = (pool) => Array(64).fill(pool);
const largest = Array.from({ length: 8 }, (_, index) => ({
  inputs: limit("ironwood"),
  recipients: limit(index === 7 ? "ironwood" : "transparent"),
  change: limit("ironwood"),
}));
const ranked = recommendPayment(largest);
assert.equal(ranked.recommendedIndex, 7);
assert.equal(ranked.comparisons.length, 28);
assert.equal(ranked.comparisons.at(-1).rightAdvantages.length, 128);
assert.equal(recommendPayment([crossing, direct]).recommendedIndex, 1);
assert.throws(() => recommendPayment([...largest, direct]), TypeError);
assert.throws(
  () => reviewPayment({ ...direct, recipients: Array(65).fill("ironwood") }),
  TypeError,
);

function measure(operation, samples = 200) {
  for (let i = 0; i < 20; i++) operation();
  const times = [];
  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    operation();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const percentile = (fraction) => Number(times[Math.ceil(fraction * samples) - 1].toFixed(4));
  return { samples, p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
}

const report = {
  node: process.version,
  plans: counts,
  review: measure(() => reviewPayment(direct)),
  pair: measure(() => recommendPayment([crossing, direct])),
  eightPlansOf64Rows: measure(() => recommendPayment(largest), 50),
};
console.log(JSON.stringify(report, null, 2));
