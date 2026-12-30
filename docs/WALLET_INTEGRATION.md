# Add a privacy review to a Zcash wallet

Start in the wallet planner, after coin selection has resolved the actual receiver and change pools. Review a proposed payment before asking for authorization. Use one review instance per draft. The SDK cannot tell whether two payments share a recipient or whether the wallet will sign the displayed plan.

## Choose a boundary

| Wallet has | TypeScript | Rust |
| --- | --- | --- |
| A single proposal in display order | `reviewPayment` | `review_payment` |
| Local indices that differ from storage order | `createWalletPreview` | `assess_wallet_plan`, then `explain_assessment` |
| Two to eight alternatives with matching display rows | `recommendWalletPayment` | `recommend_wallet_payment` |
| Pool lists already in display order | `recommendPayment` | `recommend_payment` |

For setup, see the [Rust examples](../crates/quantum-core/README.md#run-the-rust-examples), [ESM build](../packages/core/README.md#try-the-open-source-developer-alpha) and [compatibility policy](SDK_COMPATIBILITY.md).

## Build a minimal summary

1. Check the network and upgrade locally. This model covers the documented NU8 mainnet rules for one independent payment step. Mark anything outside them unavailable. Keep linked payments, internal transfers, multi-step plans and ephemeral change out of a one-step review.
2. Include only selected inputs. Derive each recipient pool from the resolved receiver. Present recipients in the order the wallet shows them. Separate change before flattening outputs. Use `[]` only for confirmed absence of change. Use `["unknown"]` for unresolved change. Never drop a row.
3. Keep addresses, amounts, fees, memos, keys, note references, wallet IDs and transaction IDs inside the wallet. Construct a new object for every edit. Never spread a wallet object into an SDK request or attach a raw response to analytics.

### Example with two payment rows

The wallet stores row 2 before row 9. The user sees row 9 first. A review of these synthetic inputs must keep that order.

```ts
import { createWalletPreview, explainAssessment, type WalletPlan } from "@quantumlens/core";

const preview = createWalletPreview();
const submit = preview.edit();
const plan = {
  network: "mainnet",
  steps: [{
    kind: "payment",
    inputs: ["ironwood"],
    payments: [{ index: 2, pool: "transparent" }, { index: 9, pool: "ironwood" }],
    displayOrder: [9, 2],
    change: [{ pool: "ironwood", ephemeral: false }],
  }],
} as const satisfies WalletPlan;

await submit(plan);
const state = preview.state;
if (state.kind === "ready") {
  const notices = explainAssessment(state.assessment);
  // Recipient notice index 0 belongs to row 9. Index 1 belongs to row 2.
  // This mixed payment is partial. Keep unknown amounts visible as unknown.
}
preview.clear();
```

The [runnable example](../packages/core/examples/wallet-preview.mjs) also exercises cancellation, stale worker replies and invalid mappings. Run `pnpm demo:wallet-preview` after building the SDK.

## Render and invalidate

| State or outcome | Wallet behavior |
| --- | --- |
| Editing, pending, error or unsupported | Remove the old report and recommendation immediately. Show the current reason without logging the failed request. |
| Modeled | Render each field. The model describes a public-chain observer. Counterparties, timing, metadata and wallet reuse are outside that view. |
| Partial | Keep the unknown fields explicit. Never promote a partial result to a private-payment badge. |
| Restricted | Pause the ordinary review and check the route with the wallet's consensus and pool rules. |
| Recommended | Map the zero-based candidate index back to the original list. Present the option with its fee and ask the user to select it. Leave the existing payment unchanged. |
| Tie, tradeoff, incomplete or insufficient | There is no winner. Explain differences or ask for missing information. |

Call `edit()` before starting each asynchronous replan. Use the returned callback once and read the current state after completion. For worker-backed wallet previews, stop the worker on abort. Clear the preview and any comparison on account changes or close. A custom engine is trusted code. The SDK's reply checks cannot authenticate a worker or its inputs.

## Keep the approval in the wallet

Verify intent, asset, addresses, amounts, memos and payment order locally before comparing plans. Check fees separately. A user-selected alternative needs a fresh proposal and review. Bind approval to the complete current plan, including the selected inputs, recipients, change, fee and target height. Discard approval on any change. An uncertain submission requires a wallet history check before retrying.

[Zingo PC](../integrations/zingo-pc/README.md) demonstrates review and authorization in a dedicated regtest trial. [Zkool](../integrations/zkool/README.md) prepares two independently reviewed proposals for the same payment before the user chooses. Each unsigned package has its own review. The confirmation screen updates the fee, outputs and review as one selection. Once either package is discarded or presented to the signer, both handles become unusable. Its Linux tests exercise transparent, Ironwood and mixed inputs in a disposable wallet. Neither example constitutes upstream acceptance or a production security review.
