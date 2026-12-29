import {
  type Assessment,
  assessProposal,
  createProposalPreview,
  type Proposal,
} from "@quantumlens/core";
import { expect, it, vi } from "vitest";

const same: Proposal = { inputs: ["ironwood"], recipients: ["ironwood"], change: [] };
const crossing: Proposal = { ...same, inputs: ["sapling"] };

it("removes the previous report on every edit and preserves partial and restricted outcomes", async () => {
  const preview = createProposalPreview();
  expect(preview.state).toStrictEqual({ kind: "idle" });
  for (const [summary, status] of [
    [same, "modeled"],
    [same, "modeled"],
    [{ ...same, inputs: ["unknown"] }, "partial"],
    [{ ...same, recipients: ["sapling"] }, "restricted"],
    [{ ...crossing, recipients: ["ironwood", "transparent"], change: ["sapling"] }, "partial"],
  ] satisfies [Proposal, string][]) {
    const review = preview.edit();
    expect(preview.state).toStrictEqual({ kind: "editing" });
    const done = review(summary);
    expect(preview.state).toStrictEqual({ kind: "pending" });
    await done;
    expect(preview.state).toStrictEqual({ kind: "ready", assessment: assessProposal(summary) });
    expect(preview.state).toMatchObject({ assessment: { status } });
  }
  preview.clear();
  expect(preview.state).toStrictEqual({ kind: "idle" });
});

it("ignores late proposal builders, repeated submissions and cleared edits", async () => {
  const assess = vi.fn(assessProposal);
  const preview = createProposalPreview(assess);
  const old = preview.edit();
  const current = preview.edit();
  await old(crossing);
  expect(preview.state).toStrictEqual({ kind: "editing" });
  await current(same);
  await current(crossing);
  expect(preview.state).toStrictEqual({ kind: "ready", assessment: assessProposal(same) });
  const abandoned = preview.edit();
  preview.clear();
  await abandoned(same);
  expect(preview.state).toStrictEqual({ kind: "idle" });
  expect(assess).toHaveBeenCalledTimes(1);
});

it("ignores out-of-order success and failure across identical edits", async () => {
  const first = Promise.withResolvers<Assessment>();
  const second = Promise.withResolvers<Assessment>();
  const last = Promise.withResolvers<Assessment>();
  const assess = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
    .mockReturnValueOnce(last.promise);
  const preview = createProposalPreview(assess);
  const one = preview.edit()(same);
  const two = preview.edit()(same);
  const three = preview.edit()(same);
  second.resolve(assessProposal(same));
  await two;
  expect(preview.state).toStrictEqual({ kind: "pending" });
  last.resolve(assessProposal(same));
  await three;
  first.reject(new Error("synthetic failure"));
  await one;
  expect(preview.state).toStrictEqual({ kind: "ready", assessment: assessProposal(same) });
});

it("does not revive a result after a newer error or a clear while the engine is busy", async () => {
  for (const clear of [false, true]) {
    const late = Promise.withResolvers<Assessment>();
    const preview = createProposalPreview(
      vi
        .fn()
        .mockReturnValueOnce(late.promise)
        .mockRejectedValueOnce(new Error("synthetic detail")),
    );
    const old = preview.edit()(same);
    if (clear) preview.clear();
    else await preview.edit()(crossing);
    late.resolve(assessProposal(same));
    await old;
    expect(preview.state).toStrictEqual(
      clear ? { kind: "idle" } : { kind: "error", reason: "engine" },
    );
  }
});

it("isolates the caller's inputs, the adapter's reply and each state snapshot", async () => {
  const input: Proposal = { ...same, recipients: ["ironwood"] };
  const reply = assessProposal(same);
  const preview = createProposalPreview(async (copy) => {
    await Promise.resolve();
    expect(copy).toStrictEqual(same);
    return reply;
  });
  const done = preview.edit()(input);
  input.recipients[0] = "transparent";
  await done;
  reply.recipients.length = 0;
  const snapshot = preview.state;
  if (snapshot.kind === "ready") snapshot.assessment.status = "restricted";
  expect(preview.state).toStrictEqual({ kind: "ready", assessment: assessProposal(same) });
});

it("rejects malformed or augmented descriptors before handing them to the adapter", async () => {
  const assess = vi.fn(assessProposal);
  const preview = createProposalPreview(assess);
  const getter = vi.fn(() => ["ironwood"]);
  for (const bad of [
    null,
    {},
    { ...same, memo: "synthetic field" },
    { ...same, [Symbol("extra")]: 1 },
    { ...same, recipients: [] },
    { ...same, recipients: ["unrecognized"] },
    { ...same, change: Array(65).fill("unknown") },
    { ...same, inputs: new Array(1) },
    { ...same, inputs: Object.assign(["ironwood"], { extra: "synthetic field" }) },
    Object.defineProperty({ ...same }, "amount", { value: "synthetic field" }),
    Object.defineProperty({ ...same }, "inputs", { get: getter }),
    { ...same, recipients: Object.defineProperty([], 0, { get: getter }) },
  ]) {
    await preview.edit()(bad as Proposal);
    expect(preview.state).toStrictEqual({ kind: "error", reason: "input" });
  }
  expect(assess).not.toHaveBeenCalled();
  expect(getter).not.toHaveBeenCalled();
});

it("never displays an inferable address from an adapter", async () => {
  const plan: Proposal = { ...same, change: ["ironwood"] };
  const report = assessProposal(plan);
  for (const bad of [
    { ...report, sender: "inferable" },
    { ...report, recipients: [{ ...report.recipients[0], address: "inferable" }] },
    { ...report, change: ["inferable"] },
  ]) {
    const preview = createProposalPreview(() => bad as Assessment);
    await preview.edit()(plan);
    expect(preview.state).toStrictEqual({ kind: "error", reason: "engine" });
  }
});

it("turns thrown errors and malformed adapter replies into the same empty failure", async () => {
  const report = assessProposal(same);
  for (const bad of [
    null,
    { ...report, status: "approved" },
    { ...report, account: "synthetic field" },
    { ...report, recipients: [] },
    { ...report, change: ["hidden"] },
    { ...report, recipients: [{ ...report.recipients[0], note: "synthetic field" }] },
    { ...report, recipients: [{ ...report.recipients[0], amount: "synthetic field" }] },
    { ...report, change: Object.assign([], { [Symbol("extra")]: 1 }) },
    Object.defineProperty({ ...report }, "hidden", { value: "synthetic field" }),
  ]) {
    const preview = createProposalPreview(() => bad as Assessment);
    await preview.edit()(same);
    expect(preview.state).toStrictEqual({ kind: "error", reason: "engine" });
  }
  const preview = createProposalPreview(() => {
    throw new Error("synthetic detail");
  });
  await preview.edit()(same);
  expect(preview.state).toStrictEqual({ kind: "error", reason: "engine" });
});
