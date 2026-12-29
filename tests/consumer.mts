// CI copies this file beside a fresh npm installation of the packed SDK.
import {
  type Assessment,
  assessProposal,
  createProposalPreview,
  createWalletPreview,
  type Proposal,
  type ProposalPreview,
  type ProposalPreviewState,
  type WalletPlan,
  type WalletPreview,
  type WalletPreviewState,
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

const upgrade: MainnetUpgrade = mainnetUpgrades[0];
export const comparison: MainnetComparison = assessMainnet(upgrade.height, upgrade.branch);
export const referenceDate: string = reviewedOn;
