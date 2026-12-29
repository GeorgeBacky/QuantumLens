import {
  type Assessment,
  assessProposal,
  createWalletPreview,
  type Proposal,
  recommendPayment,
  recommendWalletPayment,
  type WalletPlan,
} from "@quantumlens/core";
import { expect, it, vi } from "vitest";

const payment = {
  kind: "payment",
  inputs: ["ironwood"],
  displayOrder: [9, 2],
  payments: [
    { index: 2, pool: "transparent" },
    { index: 9, pool: "ironwood" },
  ],
  change: [{ pool: "ironwood", ephemeral: false }],
} as const;
const plan = { network: "mainnet", steps: [payment] } as const satisfies WalletPlan;
const ordered: Proposal = {
  inputs: ["ironwood"],
  recipients: ["ironwood", "transparent"],
  change: ["ironwood"],
};

it("compares the same indexed payments despite different wallet storage order", () => {
  const exposed = {
    ...payment,
    payments: [
      { index: 2, pool: "transparent" },
      { index: 9, pool: "transparent" },
    ],
  } as const;
  const hidden = {
    ...payment,
    payments: [
      { index: 9, pool: "ironwood" },
      { index: 2, pool: "ironwood" },
    ],
  } as const;
  const result = recommendWalletPayment([
    { ...plan, steps: [exposed] },
    { ...plan, steps: [hidden] },
  ]);
  expect(result).toStrictEqual({
    kind: "ready",
    recommendation: recommendPayment([
      { ...ordered, recipients: ["transparent", "transparent"] },
      { ...ordered, recipients: ["ironwood", "ironwood"] },
    ]),
  });
  expect(result).toMatchObject({ recommendation: { recommendedIndex: 1 } });
  for (const mismatch of [
    { ...hidden, displayOrder: [2, 9] },
    {
      ...hidden,
      displayOrder: [8, 2],
      payments: [{ index: 8, pool: "ironwood" }, hidden.payments[1]],
    },
  ] as const) {
    expect(
      recommendWalletPayment([
        { ...plan, steps: [exposed] },
        { ...plan, steps: [mismatch] },
      ]),
    ).toStrictEqual({ kind: "error", reason: "input" });
  }
});

it("rejects the entire comparison when a wallet candidate cannot be reviewed", () => {
  const read = vi.fn(() => "fictional");
  for (const bad of [
    [plan],
    Array(9).fill(plan),
    new Array(2),
    Object.defineProperty([plan, plan], 0, { get: read }),
    Object.assign([plan, plan], { memo: "fictional" }),
    [plan, { ...plan, network: "regtest" }],
    [plan, { ...plan, steps: [Object.defineProperty({ ...payment }, "payments", { get: read })] }],
    [
      plan,
      { ...plan, steps: [{ ...payment, payments: [payment.payments[0], payment.payments[0]] }] },
    ],
  ]) {
    expect(recommendWalletPayment(bad as WalletPlan[])).toStrictEqual({
      kind: "error",
      reason: "input",
    });
  }
  expect(read).not.toHaveBeenCalled();
  for (const [reason, steps] of [
    ["linked", [{ kind: "linked" }]],
    ["internal", [{ kind: "internal" }]],
    ["multiStep", [payment, payment]],
    ["ephemeral", [{ ...payment, change: [{ pool: "ironwood", ephemeral: true }] }]],
  ] as const) {
    expect(recommendWalletPayment([plan, { ...plan, steps }])).toStrictEqual({
      kind: "unsupported",
      reason,
    });
  }
});

it("joins by local index in display order and sends only pool categories to the reviewer", async () => {
  const assess = vi.fn(assessProposal);
  const preview = createWalletPreview(assess);
  await preview.edit()(plan);
  expect(preview.state).toMatchObject({
    kind: "ready",
    assessment: { status: "partial", recipients: [{ address: "hidden" }, { address: "public" }] },
  });
  expect(assess.mock.calls[0]?.[0]).toStrictEqual(ordered);
  await preview.edit()({ ...plan, steps: [{ ...payment, displayOrder: [2, 9] }] });
  expect(assess.mock.calls[1]?.[0]).toStrictEqual({
    ...ordered,
    recipients: ["transparent", "ironwood"],
  });
  expect(preview.state).toMatchObject({
    kind: "ready",
    assessment: { recipients: [{ address: "public" }, { address: "hidden" }] },
  });
});

it("keeps uncertainty, restrictions and explicit absence of change distinct", async () => {
  const preview = createWalletPreview();
  for (const [pool, status, amount] of [
    ["ironwood", "modeled", "hidden"],
    ["unknown", "partial", "unknown"],
    ["sapling", "restricted", "unknown"],
  ] as const) {
    await preview.edit()({
      ...plan,
      steps: [{ ...payment, displayOrder: [0], payments: [{ index: 0, pool }], change: [] }],
    });
    expect(preview.state).toMatchObject({
      kind: "ready",
      assessment: { status, change: [], recipients: [{ amount }] },
    });
  }
  await preview.edit()({
    ...plan,
    steps: [{ ...payment, change: [{ pool: "unknown", ephemeral: false }] }],
  });
  expect(preview.state).toMatchObject({
    kind: "ready",
    assessment: { status: "partial", change: ["unknown"] },
  });
});

it("rejects duplicate, missing, invalid and unrelated payment indices before assessment", async () => {
  const assess = vi.fn(assessProposal);
  const preview = createWalletPreview(assess);
  for (const patch of [
    { displayOrder: [2, 2] },
    { displayOrder: [9, 7] },
    { displayOrder: [9] },
    { payments: [] },
    { payments: [payment.payments[0], payment.payments[0]] },
    ...[-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, "2", null].map((index) => ({
      displayOrder: [index],
      payments: [{ index, pool: "transparent" }],
    })),
  ]) {
    await preview.edit()({ ...plan, steps: [{ ...payment, ...patch }] } as WalletPlan);
    expect(preview.state).toStrictEqual({ kind: "error", reason: "input" });
  }
  expect(assess).not.toHaveBeenCalled();
});

it("bounds all lists without truncating or silently dropping entries", async () => {
  const preview = createWalletPreview();
  const indexes = Array.from({ length: 64 }, (_, i) => Number.MAX_SAFE_INTEGER - i);
  const step = {
    kind: "payment",
    inputs: Array(64).fill("ironwood"),
    displayOrder: indexes,
    payments: indexes.map((index) => ({ index, pool: "ironwood" as const })),
    change: Array(64).fill(payment.change[0]),
  } as const;
  await preview.edit()({ ...plan, steps: [step] });
  const result = preview.state;
  expect(result.kind).toBe("ready");
  if (result.kind === "ready") {
    expect(result.assessment.recipients).toHaveLength(64);
    expect(result.assessment.change).toHaveLength(64);
  }
  for (const key of ["inputs", "payments", "displayOrder", "change"] as const) {
    await preview.edit()({ ...plan, steps: [{ ...step, [key]: [...step[key], step[key][0]] }] });
    expect(preview.state).toStrictEqual({ kind: "error", reason: "input" });
  }
});

it("drops malformed or augmented fields without invoking accessors or echoing private details", async () => {
  const read = vi.fn(() => {
    throw new Error("fictional detail");
  });
  const extra = Symbol("private");
  const assess = vi.fn(assessProposal);
  const preview = createWalletPreview(assess);
  const accessor = (item: object, key: string) =>
    Object.defineProperty({ ...item }, key, { get: read });
  for (const bad of [
    null,
    {},
    { ...plan, network: "testnet" },
    { ...plan, steps: [] },
    { ...plan, steps: [null] },
    { ...plan, steps: new Array(1) },
    { ...plan, [extra]: 1 },
    accessor(plan, "steps"),
    ...[
      { inputs: [] },
      { kind: "other" },
      { inputs: ["invalid"] },
      { change: null },
      { change: undefined },
      { change: [{ pool: "transparent" }] },
      { change: [{ pool: "unknown", ephemeral: 0 }] },
      { change: [accessor(payment.change[0], "pool")] },
      {
        change: [Object.defineProperty({ ...payment.change[0] }, "amount", { value: "fictional" })],
      },
      { payments: [payment.payments[0], accessor(payment.payments[1], "index")] },
      { payments: [payment.payments[0], { ...payment.payments[1], memo: "fictional" }] },
      { payments: [{ ...payment.payments[0], pool: "unlisted" }, payment.payments[1]] },
      { displayOrder: Object.assign([2, 9], { [extra]: true }) },
      { inputs: Object.defineProperty([], 0, { get: read }) },
      { address: "fictional" },
    ].map((patch) => ({ ...plan, steps: [{ ...payment, ...patch }] })),
    { ...plan, steps: [accessor(payment, "kind")] },
    { ...plan, steps: [{ kind: "linked", note: "fictional" }] },
  ]) {
    await preview.edit()(bad as WalletPlan);
    expect(preview.state).toStrictEqual({ kind: "error", reason: "input" });
  }
  expect(read).not.toHaveBeenCalled();
  expect(assess).not.toHaveBeenCalled();
});

it("removes the previous result on unsupported plans and never sends them to an adapter", async () => {
  const assess = vi.fn(assessProposal);
  const preview = createWalletPreview(assess);
  for (const [steps, reason] of [
    [[payment, payment], "multiStep"],
    [[{ kind: "linked" }], "linked"],
    [[{ kind: "internal" }], "internal"],
    [
      [{ ...payment, change: [...payment.change, { pool: "transparent", ephemeral: true }] }],
      "ephemeral",
    ],
  ] as const) {
    await preview.edit()(plan);
    expect(preview.state.kind).toBe("ready");
    const submit = preview.edit();
    expect(preview.state.kind).toBe("editing");
    await submit({ network: "mainnet", steps });
    await submit(plan);
    expect(preview.state).toStrictEqual({ kind: "unsupported", reason });
  }
  expect(assess).toHaveBeenCalledTimes(4);
});

it("aborts pending work on retry or clear, even if a terminated worker never replies", async () => {
  const signals: AbortSignal[] = [];
  const late = Promise.withResolvers<Assessment>();
  const preview = createWalletPreview((_input, signal) => {
    signals.push(signal);
    return late.promise;
  });
  const stale = preview.edit();
  const fresh = preview.edit();
  await stale(plan);
  expect(signals).toHaveLength(0);
  const old = fresh(plan);
  expect(preview.state.kind).toBe("pending");
  const retry = preview.edit();
  expect(signals[0]?.aborted).toBe(true);
  await old;
  expect(preview.state.kind).toBe("editing");
  const pending = retry(plan);
  expect(signals[1]?.aborted).toBe(false);
  preview.clear();
  expect(signals[1]?.aborted).toBe(true);
  await pending;
  late.reject(new Error("fictional failure"));
  await Promise.resolve();
  expect(preview.state).toStrictEqual({ kind: "idle" });
});

it("keeps the newest draft on late success, malformed replies, errors and unsupported edits", async () => {
  const late = Promise.withResolvers<Assessment>();
  const preview = createWalletPreview(
    vi
      .fn()
      .mockReturnValueOnce(late.promise)
      .mockResolvedValueOnce({ ...assessProposal(ordered), recipients: [] })
      .mockRejectedValueOnce(new Error("fictional detail"))
      .mockImplementation(assessProposal),
  );
  const pending = preview.edit()(plan);
  await preview.edit()({ ...plan, steps: [{ kind: "internal" }] });
  late.resolve(assessProposal(ordered));
  await pending;
  expect(preview.state).toStrictEqual({ kind: "unsupported", reason: "internal" });
  for (let i = 0; i < 2; i++) {
    await preview.edit()(plan);
    expect(preview.state).toStrictEqual({ kind: "error", reason: "engine" });
  }
  await preview.edit()(plan);
  const snapshot = preview.state;
  if (snapshot.kind === "ready") snapshot.assessment.change.pop();
  expect(preview.state).toStrictEqual({ kind: "ready", assessment: assessProposal(ordered) });
});

it("keeps a switch of account made by an abort handler ahead of an interrupted retry", async () => {
  const preview = createWalletPreview((_, signal) => {
    signal.addEventListener("abort", () => preview.clear(), { once: true });
    return new Promise<Assessment>(() => {});
  });
  const first = preview.edit()(plan);
  const retry = preview.edit();
  await first;
  await retry(plan);
  expect(preview.state).toStrictEqual({ kind: "idle" });
});

it("copies the current draft before the wallet can reorder or replace its own rows", async () => {
  const editable = {
    ...payment,
    inputs: [...payment.inputs],
    displayOrder: [9, 2],
    payments: [...payment.payments],
    change: [...payment.change],
  };
  const preview = createWalletPreview(async (pools) => {
    await Promise.resolve();
    return assessProposal(pools);
  });
  const done = preview.edit()({ ...plan, steps: [editable] });
  editable.inputs.pop();
  editable.displayOrder.reverse();
  editable.payments.pop();
  editable.change.pop();
  await done;
  expect(preview.state).toStrictEqual({ kind: "ready", assessment: assessProposal(ordered) });
});
