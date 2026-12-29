import {
  type Assessment,
  assessProposal,
  createWalletPreview,
  explainAssessment,
  type PaymentReview,
  type PrivacyNotice,
  type Proposal,
  reviewPayment,
} from "@quantumlens/core";
import { expect, it, vi } from "vitest";

const same: Proposal = { inputs: ["ironwood"], recipients: ["ironwood"], change: [] };

function check(input: Proposal): PrivacyNotice[] {
  const review: PaymentReview = reviewPayment(input);
  expect(review.assessment).toStrictEqual(assessProposal(input));
  expect(review.notices).toStrictEqual(explainAssessment(review.assessment));
  for (const notice of review.notices) {
    expect(notice.message.trim()).not.toBe("");
    if (notice.scope === "transaction") expect(notice).not.toHaveProperty("index");
  }
  return review.notices;
}

it.each([
  ["ironwood", "samePool"],
  ["sapling", "poolTransfer"],
  ["orchard", "poolTransfer"],
  ["transparent", "shielding"],
  ["pqTransparent", "shielding"],
] as const)("explains a payment from %s without changing the engine result", (input, code) => {
  const notices = check({ ...same, inputs: [input] });
  expect(notices).toMatchObject([
    ...(code === "shielding" ? [{ scope: "transaction", code: "publicSender" }] : []),
    { scope: "recipient", index: 0, code },
    { scope: "transaction", code: "publicFee" },
  ]);
});

it("keeps known disclosures visible in a partial batch and indexes change separately", () => {
  const notices = check({
    inputs: ["sapling", "transparent"],
    recipients: ["pqTransparent", "ironwood", "transparent"],
    change: ["ironwood", "unknown", "transparent", "pqTransparent"],
  });
  expect(notices[0]).toMatchObject({ scope: "transaction", code: "partialReview" });
  expect(notices.at(-1)).toMatchObject({ scope: "transaction", code: "publicFee" });
  expect(notices).toContainEqual(
    expect.objectContaining({ scope: "transaction", code: "publicSender" }),
  );
  expect(notices.filter((n) => n.scope === "recipient")).toMatchObject([
    { index: 0, code: "publicRecipient" },
    { index: 1, code: "unknownAmount" },
    { index: 2, code: "publicRecipient" },
  ]);
  expect(notices.filter((n) => n.scope === "change")).toMatchObject([
    { index: 1, code: "unknownChange" },
    { index: 2, code: "publicChange" },
    { index: 3, code: "publicChange" },
  ]);
});

it("distinguishes an unknown address from a hidden address with an unknown amount", () => {
  const notices = check({ ...same, inputs: ["unknown"], recipients: ["unknown", "ironwood"] });
  expect(notices[0]?.code).toBe("partialReview");
  expect(notices).toContainEqual(
    expect.objectContaining({ scope: "transaction", code: "unknownSender" }),
  );
  expect(notices).toContainEqual(
    expect.objectContaining({ scope: "recipient", index: 0, code: "unknownRecipient" }),
  );
  expect(notices).toContainEqual(
    expect.objectContaining({ scope: "recipient", index: 1, code: "unknownAmount" }),
  );
  expect(notices.some((n) => n.code === "samePool")).toBe(false);
});

it("preserves partial status even when every amount has an explanation", () => {
  const transparent = check({ inputs: ["shielded"], recipients: ["transparent"], change: [] });
  const crossing = check({ ...same, inputs: ["orchard"], change: ["orchard"] });
  expect(transparent.map((n) => n.code)).toEqual(["partialReview", "publicRecipient", "publicFee"]);
  expect(crossing.map((n) => n.code)).toEqual(["partialReview", "poolTransfer", "publicFee"]);
});

it("suppresses the entire ordinary preview when a payment or change is restricted", () => {
  for (const plan of [
    { ...same, recipients: ["orchard", "transparent"] },
    { inputs: ["transparent"], recipients: ["transparent"], change: ["sapling"] },
  ] satisfies Proposal[]) {
    expect(check(plan)).toMatchObject([{ scope: "transaction", code: "restrictedPlan" }]);
  }
});

it("keeps all 64 rows per list and rejects 65 without truncation", () => {
  const full: Proposal = {
    inputs: Array(64).fill("ironwood"),
    recipients: Array(64).fill("transparent"),
    change: Array(64).fill("transparent"),
  };
  const notices = check(full);
  for (const scope of ["recipient", "change"]) {
    const rows = notices.flatMap((n) =>
      n.scope !== "transaction" && n.scope === scope ? [n.index] : [],
    );
    expect(rows).toEqual(Array.from({ length: 64 }, (_, i) => i));
  }
  for (const field of ["inputs", "recipients", "change"]) {
    expect(() => reviewPayment({ ...full, [field]: Array(65).fill("transparent") })).toThrow(
      TypeError,
    );
  }
});

it("targets current display positions after the wallet reorders a draft", async () => {
  const preview = createWalletPreview();
  for (const displayOrder of [
    [91, 23],
    [23, 91],
  ]) {
    const submit = preview.edit();
    expect(preview.state).toStrictEqual({ kind: "editing" });
    await submit({
      network: "mainnet",
      steps: [
        {
          kind: "payment",
          inputs: ["ironwood"],
          displayOrder,
          payments: [
            { index: 23, pool: "transparent" },
            { index: 91, pool: "ironwood" },
          ],
          change: [],
        },
      ],
    });
    const state = preview.state;
    if (state.kind !== "ready") throw new Error("Missing wallet assessment");
    const notices = explainAssessment(state.assessment);
    expect(notices.filter((n) => n.scope === "recipient")).toMatchObject(
      displayOrder.map((id, index) => ({
        index,
        code: id === 23 ? "publicRecipient" : "unknownAmount",
      })),
    );
  }
  preview.clear();
});

function rejectsPrivately(run: () => unknown) {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    expect(String(error)).not.toContain("fictional");
    return;
  }
  throw new Error("Expected an invalid review to fail");
}

it("rejects unexpected proposal data without reading accessors or echoing private fields", () => {
  expect(reviewPayment).toBeTypeOf("function");
  const read = vi.fn(() => "fictional");
  for (const bad of [
    null,
    { ...same, inputs: [] },
    { ...same, recipients: [] },
    { ...same, inputs: ["fictional"] },
    { ...same, memo: "fictional" },
    { ...same, change: new Array(1) },
    { ...same, inputs: Object.assign(["ironwood"], { [Symbol("fictional")]: true }) },
    Object.defineProperty({ ...same }, "amount", { value: "fictional" }),
    Object.defineProperty({ ...same }, "inputs", { get: read }),
    { ...same, recipients: Object.defineProperty([], 0, { get: read }) },
  ]) {
    rejectsPrivately(() => reviewPayment(bad as Proposal));
  }
  expect(read).not.toHaveBeenCalled();
});

it("rejects inconsistent, malformed or augmented assessments without leaking details", () => {
  expect(explainAssessment).toBeTypeOf("function");
  const report = assessProposal(same);
  const row = report.recipients[0];
  const read = vi.fn(() => "fictional");
  for (const bad of [
    null,
    { ...report, status: "restricted" },
    { ...report, sender: "inferable" },
    { ...report, fee: "hidden" },
    { ...report, change: ["inferable"] },
    { ...report, change: Array(65).fill("hidden") },
    { ...report, recipients: [] },
    { ...report, recipients: Array(65).fill(row) },
    { ...report, recipients: [{ ...row, amount: "public" }] },
    { ...report, recipients: [{ ...row, address: "public" }] },
    { ...report, recipients: [{ ...row, reason: "poolTransfer" }] },
    { ...report, recipients: [{ ...row, memo: "fictional" }] },
    { ...report, recipients: [Object.defineProperty({ ...row }, "amount", { get: read })] },
    { ...report, change: Object.assign([], { [Symbol("fictional")]: true }) },
    Object.defineProperty({ ...report }, "wallet", { value: "fictional" }),
    Object.defineProperty({ ...report }, "recipients", { get: read }),
  ]) {
    rejectsPrivately(() => explainAssessment(bad as Assessment));
  }
  expect(read).not.toHaveBeenCalled();
});
