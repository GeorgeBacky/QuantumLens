import assert from "node:assert/strict";
import { assessProposal, createProposalPreview } from "@quantumlens/core";

// Hold the first synthetic result until the wallet has reviewed a later edit.
const delay = Promise.withResolvers();
let first = true;
const preview = createProposalPreview(async (summary) => {
  const report = assessProposal(summary);
  if (first) {
    first = false;
    await delay.promise;
  }
  return report;
});

const pools = { inputs: ["ironwood"], recipients: ["ironwood"], change: [] };
const previous = preview.edit()(pools);
const review = preview.edit();
assert.deepEqual(preview.state, { kind: "editing" });
await review({ ...pools, inputs: ["sapling"] });
delay.resolve();
await previous;
assert.equal(preview.state.assessment.recipients[0].amount, "inferable");

// Even when an edit leaves the pool names unchanged, invalidate before rebuilding.
const retry = preview.edit();
assert.deepEqual(preview.state, { kind: "editing" });
await retry({ ...pools, inputs: ["sapling"] });
assert.equal(preview.state.assessment.status, "modeled");
await preview.edit()({ ...pools, inputs: ["unknown"] });
assert.equal(preview.state.assessment.status, "partial");
await preview.edit()({ ...pools, recipients: ["sapling"] });
assert.equal(preview.state.assessment.status, "restricted");
await preview.edit()({ ...pools, inputs: [] });
assert.deepEqual(preview.state, { kind: "error", reason: "input" });
preview.clear();
assert.deepEqual(preview.state, { kind: "idle" });
