import {
  assessProposal,
  type PrivacyRecommendation,
  type Proposal,
  recommendPayment,
} from "@quantumlens/core";
import { expect, it, vi } from "vitest";

const same: Proposal = { inputs: ["ironwood"], recipients: ["ironwood"], change: [] };
const crossing: Proposal = { ...same, inputs: ["sapling"] };
const shielding: Proposal = { ...same, inputs: ["transparent"] };
const payout: Proposal = { ...same, recipients: ["transparent"] };
const restricted: Proposal = { ...same, recipients: ["orchard"] };
const partial: Proposal = { ...same, inputs: ["unknown"] };

function check(
  candidates: readonly Proposal[],
  decision: PrivacyRecommendation["decision"],
  shortlist: number[],
): PrivacyRecommendation["comparisons"] {
  const result: PrivacyRecommendation = recommendPayment(candidates);
  const assessments = candidates.map(assessProposal);
  expect(result.message.trim()).not.toBe("");
  expect(result).toStrictEqual({
    decision,
    recommendedIndex: decision === "recommended" ? shortlist[0] : null,
    shortlist,
    message: result.message,
    assessments,
    comparisons: result.comparisons,
  });
  const pairs: number[][] = [];
  if (shortlist.length) {
    const modeled = assessments.flatMap((a, i) => (a.status === "modeled" ? [i] : []));
    for (const left of modeled) {
      for (const right of modeled) if (left < right) pairs.push([left, right]);
    }
  }
  expect(result.comparisons.map(({ left, right }) => [left, right])).toStrictEqual(pairs);
  return result.comparisons;
}

it("keeps candidate indices across exclusions and compares every modeled pair", () => {
  const pairs = check([payout, restricted, same, crossing], "recommended", [2]);
  expect(pairs[0]?.leftAdvantages).toEqual([]);
  expect(pairs[0]?.rightAdvantages).toHaveLength(2);
  expect(pairs[0]?.rightAdvantages).toEqual(
    expect.arrayContaining([
      { field: "recipientAddress", index: 0 },
      { field: "recipientAmount", index: 0 },
    ]),
  );
  // Both the public and the inferable amount are exposed.
  expect(pairs[1]).toStrictEqual({
    left: 0,
    right: 3,
    leftAdvantages: [],
    rightAdvantages: [{ field: "recipientAddress", index: 0 }],
  });
  expect(pairs[2]).toStrictEqual({
    left: 2,
    right: 3,
    leftAdvantages: [{ field: "recipientAmount", index: 0 }],
    rightAdvantages: [],
  });
});

it("accepts readonly pool lists and keeps a unique best profile across permutations", () => {
  const frozen = [
    { inputs: ["sapling"], recipients: ["ironwood"], change: [] },
    { inputs: ["ironwood"], recipients: ["ironwood"], change: [] },
  ] as const;
  expect(recommendPayment(frozen).recommendedIndex).toBe(1);
  check([same, crossing, payout], "recommended", [0]);
  check([crossing, same, payout], "recommended", [1]);
  check([payout, crossing, same], "recommended", [2]);
});

it("describes only the modeled subset when a restricted plan leaves two options", () => {
  const result = recommendPayment([crossing, restricted, same]);
  expect(result.message).toContain("options the model can compare");
  expect(result.recommendedIndex).toBe(2);
  expect(result.comparisons).toStrictEqual([
    { ...recommendPayment([crossing, same]).comparisons[0], left: 0, right: 2 },
  ]);
});

it("keeps equivalent best profiles tied even with another, dominated option", () => {
  const other: Proposal = { ...crossing, inputs: ["orchard"] };
  const pairs = check([crossing, payout, other], "tie", [0, 2]);
  expect(pairs[1]).toStrictEqual({ left: 0, right: 2, leftAdvantages: [], rightAdvantages: [] });
});

it("leaves conflicting advantages to the wallet even when one side has more of them", () => {
  const change: Proposal["change"] = ["transparent"];
  const withdrawal = { ...payout, change };
  const exposed = { ...withdrawal, inputs: shielding.inputs };
  const pairs = check([shielding, exposed, withdrawal], "tradeoff", [0, 2]);
  expect(pairs[1]?.leftAdvantages).toHaveLength(2);
  expect(pairs[1]?.leftAdvantages).toEqual(
    expect.arrayContaining([{ field: "recipientAddress", index: 0 }, { field: "publicChange" }]),
  );
  expect(pairs[1]?.rightAdvantages).toStrictEqual([{ field: "sender" }]);
  check([withdrawal, shielding, shielding, exposed], "tradeoff", [0, 1, 2]);
});

it("compares public change counts independently of order and hidden output count", () => {
  const first: Proposal = { ...payout, change: ["transparent", "ironwood"] };
  const more: Proposal = { ...payout, change: ["transparent", "pqTransparent"] };
  const reordered: Proposal = { ...payout, change: ["ironwood", "ironwood", "pqTransparent"] };
  const pairs = check([first, more, reordered], "tie", [0, 2]);
  expect(pairs[0]?.leftAdvantages).toStrictEqual([{ field: "publicChange" }]);
  expect(pairs[1]).toStrictEqual({ left: 0, right: 2, leftAdvantages: [], rightAdvantages: [] });
  expect(pairs[2]?.rightAdvantages).toStrictEqual([{ field: "publicChange" }]);
});

it("withholds every comparison when any assessment is partial, even with known amounts", () => {
  check([restricted, partial], "incomplete", []);
  check([payout, same, restricted, partial], "incomplete", []);
  check([{ ...payout, inputs: ["shielded"] }, same, payout], "incomplete", []);
  check([same, restricted], "insufficient", []);
  check([restricted, restricted], "insufficient", []);
});

it("covers eight candidates and all 130 advantages for 64 recipient positions", () => {
  const batch = (pool: "ironwood" | "transparent"): Proposal => ({
    inputs: Array(64).fill(pool),
    recipients: Array(64).fill(pool),
    change: Array(64).fill(pool),
  });
  const plans = Array.from({ length: 8 }, (_, i) => batch(i === 7 ? "ironwood" : "transparent"));
  const pairs = check(plans, "recommended", [7]);
  expect(pairs).toHaveLength(28);
  const last = pairs.at(-1);
  expect(last?.leftAdvantages).toStrictEqual([]);
  expect(last?.rightAdvantages).toHaveLength(130);
  expect(last?.rightAdvantages).toContainEqual({ field: "sender" });
  expect(last?.rightAdvantages).toContainEqual({ field: "publicChange" });
  for (const field of ["recipientAddress", "recipientAmount"]) {
    expect(last?.rightAdvantages.filter((advantage) => advantage.field === field)).toStrictEqual(
      Array.from({ length: 64 }, (_, index) => ({ field, index })),
    );
  }
});

it("rejects malformed candidate sets before evaluating accessors or exposing private details", () => {
  expect(recommendPayment).toBeTypeOf("function");
  const read = vi.fn(() => "fictional");
  const invalid = [
    null,
    {},
    [],
    [same],
    Array(9).fill(same),
    new Array(2),
    Object.assign([same, same], { memo: "fictional" }),
    Object.defineProperty([same, same], 0, { get: read }),
    [partial, { ...same, recipients: ["ironwood", "ironwood"] }],
    [restricted, { ...same, recipients: ["ironwood", "ironwood"] }],
    [same, { ...same, recipients: ["ironwood", "ironwood"] }],
    ...[
      null,
      { ...same, inputs: [] },
      { ...same, recipients: [] },
      { ...same, inputs: ["fictional"] },
      { ...same, change: Array(65).fill("transparent") },
      { ...same, change: new Array(1) },
      { ...same, memo: "fictional" },
      { ...same, inputs: Object.assign(["ironwood"], { [Symbol("fictional")]: true }) },
      Object.defineProperty({ ...same }, "amount", { value: "fictional" }),
      Object.defineProperty({ ...same }, "inputs", { get: read }),
      { ...same, recipients: Object.defineProperty([], 0, { get: read }) },
    ].map((bad) => [same, bad]),
  ];
  for (const candidates of invalid) {
    try {
      recommendPayment(candidates as Proposal[]);
    } catch (error) {
      expect(error).toBeInstanceOf(TypeError);
      expect(String(error)).not.toContain("fictional");
      continue;
    }
    throw new Error("Expected an invalid candidate set to fail");
  }
  expect(read).not.toHaveBeenCalled();
});
