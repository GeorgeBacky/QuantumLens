// CI copies this file beside a fresh npm installation of the packed SDK.
import {
  type Assessment,
  assessProposal,
  createProposalPreview,
  createWalletPreview,
  explainAssessment,
  type PaymentCandidate,
  type PaymentReview,
  type PrivacyAdvantage,
  type PrivacyComparison,
  type PrivacyNotice,
  type PrivacyRecommendation,
  type Proposal,
  type ProposalPreview,
  type ProposalPreviewState,
  recommendPayment,
  recommendWalletPayment,
  reviewPayment,
  type WalletPlan,
  type WalletPreview,
  type WalletPreviewState,
  type WalletRecommendation,
} from "@quantumlens/core";
import {
  assessMainnet,
  type MainnetComparison,
  type MainnetUpgrade,
  mainnetUpgrades,
  reviewedOn,
} from "@quantumlens/core/upgrades";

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

const preview: WalletPreview = createWalletPreview(async (summary, signal) => {
  const proposal: Proposal = summary;
  const cancellation: AbortSignal = signal;
  cancellation.throwIfAborted();
  // @ts-expect-error The adapter receives only one proposal, never the wallet plan.
  void summary.steps;
  // @ts-expect-error Display indices stay in the wallet.
  void summary.displayOrder;
  // @ts-expect-error Payment records have already become ordered recipient pools.
  void summary.payments;
  // @ts-expect-error Change contains pool names only.
  void summary.change[0]?.ephemeral;
  return assessProposal(proposal);
});

function review(state: WalletPreviewState) {
  if (state.kind === "unsupported") {
    const reason: "multiStep" | "linked" | "internal" | "ephemeral" = state.reason;
    return reason;
  }
  const current: ProposalPreviewState = state;
  if (current.kind === "ready") {
    const result: Assessment = current.assessment;
    const notices: PrivacyNotice[] = explainAssessment(result);
    for (const notice of notices) {
      if (notice.scope === "transaction") {
        // @ts-expect-error Transaction messages cannot be attached to a payment row.
        void notice.index;
      } else {
        void (notice.index satisfies number);
        void (notice.message satisfies string);
      }
    }
    return result.status;
  }
  return current.kind;
}

const pending: Promise<void> = preview.edit()(plan);
await pending;
review(preview.state);
preview.clear();

const defaults = createWalletPreview();
await defaults.edit()({ network: "mainnet", steps: [{ kind: "linked" }] });
await defaults.edit()({ network: "mainnet", steps: [{ kind: "internal" }] });
await defaults.edit()({ network: "mainnet", steps: [payment, payment] });
await defaults.edit()({
  network: "mainnet",
  steps: [{ ...payment, change: [{ pool: "ironwood", ephemeral: true }] }],
});
defaults.clear();

const original: ProposalPreview = createProposalPreview();
await original.edit()({ inputs: ["sapling"], recipients: ["ironwood"], change: [] });
original.clear();

const paymentReview: PaymentReview = reviewPayment({
  inputs: ["sapling"],
  recipients: ["ironwood"],
  change: [],
});
export const firstCode: PrivacyNotice["code"] | undefined = paymentReview.notices[0]?.code;

const candidates = [
  { inputs: ["sapling"], recipients: ["ironwood"], change: [] },
  { inputs: ["ironwood"], recipients: ["ironwood"], change: [] },
] as const satisfies readonly PaymentCandidate[];
const result: PrivacyRecommendation = recommendPayment(candidates);
if (result.decision === "recommended") {
  void (result.recommendedIndex satisfies number);
} else {
  void (result.recommendedIndex satisfies null);
}
for (const pair of result.comparisons satisfies PrivacyComparison[]) {
  for (const advantage of pair.leftAdvantages satisfies PrivacyAdvantage[]) {
    if (advantage.field === "recipientAddress" || advantage.field === "recipientAmount") {
      void (advantage.index satisfies number);
    } else {
      // @ts-expect-error Sender and change comparisons have no recipient index.
      void advantage.index;
    }
  }
}
const walletChoice: WalletRecommendation = recommendWalletPayment([plan, plan]);
if (walletChoice.kind === "ready") {
  void (walletChoice.recommendation satisfies PrivacyRecommendation);
} else {
  // @ts-expect-error Never show a previous recommendation on a failed or unsupported plan.
  void walletChoice.recommendation;
}

const upgrade: MainnetUpgrade = mainnetUpgrades[0];
export const comparison: MainnetComparison = assessMainnet(upgrade.height, upgrade.branch);
export const referenceDate: string = reviewedOn;
