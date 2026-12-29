import {
  type Proposal,
  recommendPayment,
  recommendWalletPayment,
  reviewPayment,
  type WalletPlan,
} from "@quantumlens/core";
import { describe, expect, it } from "vitest";
import corpus from "../../../tests/compatibility/privacy.json";

const reviews = corpus.reviews;
const names = Object.keys(reviews) as (keyof typeof reviews)[];

function indexed(plan: Proposal): WalletPlan {
  const payments = plan.recipients.map((pool, row) => ({ index: 100 + row, pool }));
  return {
    network: "mainnet",
    steps: [
      {
        kind: "payment",
        inputs: plan.inputs,
        displayOrder: payments.map((item) => item.index),
        payments: payments.reverse(),
        change: plan.change.map((pool) => ({ pool, ephemeral: false })),
      },
    ],
  };
}

describe("shared Rust and Wasm privacy vectors", () => {
  it.each(names)("checks fields and scoped notices for %s", (id) => {
    const row = reviews[id];
    const actual = reviewPayment(row.plan as Proposal);
    const notices = actual.notices.map(({ message, ...notice }) => {
      expect(message.trim()).not.toBe("");
      return notice;
    });
    expect({ ...actual, notices }).toStrictEqual({
      assessment: row.assessment,
      notices: row.notices,
    });
  });

  it.each(Object.entries(corpus.rankings))(
    "checks original indices and ranking for %s",
    (_, row) => {
      const cases = row.plans.map((id) => reviews[id as keyof typeof reviews]);
      const plans = cases.map((entry) => entry.plan as Proposal);
      const full = recommendPayment(plans);
      const { message, ...actual } = full;
      expect(message.trim()).not.toBe("");
      expect(actual).toStrictEqual({
        ...row.expected,
        assessments: cases.map((entry) => entry.assessment),
      });
      expect(recommendWalletPayment(plans.map(indexed))).toStrictEqual({
        kind: "ready",
        recommendation: full,
      });
    },
  );
});
