import assert from "node:assert/strict";
import { assessProposal, createWalletPreview } from "@quantumlens/core";

// Synthetic pool names and local payment indices only.
const plan = (...steps) => ({ network: "mainnet", steps });
const payment = {
  kind: "payment",
  inputs: ["ironwood"],
  displayOrder: [9, 2],
  payments: [
    { index: 2, pool: "transparent" },
    { index: 9, pool: "ironwood" },
  ],
  change: [{ pool: "ironwood", ephemeral: false }],
};

// A real adapter should stop its worker on abort. Deliberately hold the first
// reply here to check that a late response cannot overwrite a newer review.
const started = Promise.withResolvers();
const release = Promise.withResolvers();
let calls = 0;
let received;
let delayed;
const preview = createWalletPreview((summary, signal) => {
  received = summary;
  const report = assessProposal(summary);
  if (++calls === 1) {
    started.resolve(signal);
    delayed = release.promise.then(() => report);
    return delayed;
  }
  return report;
});

const previous = preview.edit()(plan({ ...payment, displayOrder: [2, 9] }));
const signal = await started.promise;
assert.equal(signal.aborted, false);
assert.deepEqual(preview.state, { kind: "pending" });

// A change in display order alone needs a new review.
const review = preview.edit();
assert.equal(signal.aborted, true);
await previous; // Cancellation releases the caller before the worker replies.
assert.deepEqual(preview.state, { kind: "editing" });
await review(plan(payment));
assert.notEqual(received.inputs, payment.inputs);
assert.deepEqual(received, {
  inputs: ["ironwood"],
  recipients: ["ironwood", "transparent"],
  change: ["ironwood"],
});
const current = preview.state;
assert.equal(current.kind, "ready");
assert.deepEqual(
  current.assessment.recipients.map((recipient) => recipient.address),
  ["hidden", "public"],
);
release.resolve();
await delayed;
assert.deepEqual(preview.state, current);

// Reject incomplete mappings and keep unsupported plans out of the engine.
await preview.edit()(plan({ ...payment, displayOrder: [9, 9] }));
assert.deepEqual(preview.state, { kind: "error", reason: "input" });
for (const [draft, reason] of [
  [plan(payment, payment), "multiStep"],
  [plan({ kind: "linked" }), "linked"],
  [plan({ kind: "internal" }), "internal"],
  [plan({ ...payment, change: [{ pool: "ironwood", ephemeral: true }] }), "ephemeral"],
]) {
  await preview.edit()(draft);
  assert.deepEqual(preview.state, { kind: "unsupported", reason });
}
assert.equal(calls, 2);
preview.clear();
assert.deepEqual(preview.state, { kind: "idle" });
