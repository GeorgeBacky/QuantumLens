# @quantumlens/core

**TypeScript · Rust / WebAssembly · [MIT](LICENSE)** · [Dependency notices](THIRD_PARTY_NOTICES.txt)

Local Zcash visibility checks for mainnet. The TypeScript package bundles a synchronous Rust engine as WebAssembly. Both preview APIs accept asynchronous adapters. For a web app use a short-lived worker. No RPC, telemetry, wallet access or keys are required.

## Try the Open Source Developer Alpha

The SDK has no independent security audit. These examples use fictional plans and run locally without a wallet, browser or node connection.

Check the [registry verification guide](https://github.com/GeorgeBacky/QuantumLens/blob/main/docs/REGISTRY.md) before installing. For a verified npm release, pin the exact alpha in an ESM project with Node.js 22.18 or later.

```sh
npm install --save-exact @quantumlens/core@0.2.0-alpha.8
node node_modules/@quantumlens/core/examples/review.mjs
node node_modules/@quantumlens/core/examples/recommend.mjs
```

### Build from source

If you cannot verify a published release, build from a trusted checkout.

Use Node.js 22.18 or later, pnpm 11.25.0, Rust with rustup and a native linker. From the repository root, install the WebAssembly target and the CLI version that matches the locked Rust dependency.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.131 --locked
pnpm install --frozen-lockfile
pnpm --filter @quantumlens/core build
pnpm demo:review
pnpm demo:recommend
```

The [review demo](examples/review.mjs) prints notices for five fictional payments. The [comparison demo](examples/recommend.mjs) starts with a recommendation for option 2 and exercises all five decisions. Rebuild after editing the Rust engine or TypeScript source so the examples run against your changes.

### Try the SDK in another project

Run `pnpm verify:sdk` at the repository root to build, type-check and test the SDK, check dependency notices and create a local archive in `dist/sdk/`. From an ESM project beside the QuantumLens checkout, install the archive you built. Adjust the relative path if needed.

```sh
npm install --ignore-scripts ../QuantumLens/dist/sdk/quantumlens-core-0.2.0-alpha.8.tgz
node node_modules/@quantumlens/core/examples/review.mjs
node node_modules/@quantumlens/core/examples/recommend.mjs
```

## Show a review before signing

The wallet chooses the inputs, recipients and change. Call `reviewPayment` with just their pool categories. One call gives you the structured assessment and messages for the confirmation screen.

```ts
import { reviewPayment, type Proposal } from "@quantumlens/core";

const summary: Proposal = {
  inputs: ["sapling"],
  recipients: ["ironwood"],
  change: [],
};

const { assessment, notices } = reviewPayment(summary);
// assessment.recipients[0]?.amount === "inferable"
// notices[0] points to recipient 0 with code "poolTransfer".
```

> The recipient’s address is hidden, but the change in pool balances can reveal the amount.

Use each `PrivacyNotice.message` as plain text or translate its `code`. Do not parse the English text. Keep transaction notices visible alongside row messages. A payment with hidden addresses can still expose its amount.

| Scope | Where to show it | Codes |
| --- | --- | --- |
| `transaction` | Entire draft, no index | `restrictedPlan`, `partialReview`, `publicSender`, `unknownSender`, `publicFee` |
| `recipient` | Zero-based row in recipient display order | `publicRecipient`, `unknownRecipient`, `poolTransfer`, `shielding`, `samePool`, `unknownAmount` |
| `change` | Zero-based row in the separate change list | `publicChange`, `unknownChange` |

A restricted plan returns only `restrictedPlan`. A partial review starts with `partialReview` and retains known disclosures. Both modeled and partial reviews end with the public fee reminder. Use `assessProposal` alone if your wallet already supplies its own copy.

Already using a preview? Call `explainAssessment(current.assessment)` only when the latest state is `ready`. This uses the same Rust messages without rebuilding the proposal. Pass only a fresh result from your trusted SDK. Some contradictory fields can be detected, but a well-formed assessment cannot prove which draft produced it. Invalid summaries and malformed assessments throw `TypeError`. Clear all messages on failure or on any edit. Keep reports, errors and notices out of logs.

## Compare payment options

Use the Privacy Recommendation Engine when your wallet has already built **2–8 alternatives for one intended mainnet payment**. Verify that every plan pays the same recipients the same amounts in the same display order. A pool summary cannot verify identity, receiver consent, transaction validity or spendability.

```ts
import { recommendPayment, type PaymentCandidate } from "@quantumlens/core";

const options = [
  { inputs: ["sapling"], recipients: ["ironwood"], change: [] },
  { inputs: ["ironwood"], recipients: ["ironwood"], change: [] },
] as const satisfies readonly PaymentCandidate[];

const result = recommendPayment(options);
if (result.decision === "recommended") {
  const selected = result.recommendedIndex; // 1, the second option
  const details = result.assessments[selected];
  // Show result.message and the wallet's current fees and payment details.
}
```

> The recommended option hides the payment amount. With the other option, someone can work it out from public information.

### How the comparison works

The SDK compares the presence of a public funding address, each recipient’s address and amount separately, and the number of public change outputs. Both readable and inferable amounts count as exposed. The fee is always public. The model does not rank fee size, timing, input count, address reuse or network metadata. A recommendation describes only the compared fields.

| Decision | What to show |
| --- | --- |
| `recommended` | One option improves at least one field against each other eligible option and worsens none. Highlight it for review. |
| `tradeoff` | The remaining options protect different details. Show both sides of each difference. |
| `tie` | The remaining options have the same exposure under these rules. Keep the choice open. |
| `incomplete` | At least one assessment is partial. Withhold all comparisons until the wallet can supply complete plans. |
| `insufficient` | Fewer than two modeled options remain after excluding restricted plans. Recheck the proposed routes. |

`recommendedIndex` is null unless the decision is `recommended`. Zero is a valid index. `assessments` always follows the input order, including restricted plans. `shortlist` contains the original indices of options that no other eligible option improves upon without a loss. It is empty for `incomplete` and `insufficient`.

For example, if you insert a restricted plan between the two options above, the only comparison is between indices 0 and 2. The recommended index becomes 2. Show the restriction on the second option separately. The [comparison demo](examples/recommend.mjs) ends with this case.

Each `PrivacyComparison` identifies a modeled pair by `left` and `right`. Use `leftAdvantages` and `rightAdvantages` for localized details. In this example the right side has one advantage, `{ field: "recipientAmount", index: 0 }`. A `recipientAddress` or `recipientAmount` index is a zero-based **recipient row**, separate from the candidate index. `sender` and `publicChange` apply to the transaction. An empty advantage list on both sides means equivalent exposure.

### Indexed wallet plans

Pass the same [WalletPlan](#match-payments-to-wallet-rows) format to `recommendWalletPayment(plans)`. Payment storage order may vary. Every candidate must use the same local `displayOrder` indices. Only ordered pool classes reach WebAssembly. A `ready` result carries a `recommendation` with one of the five decisions. An `error` or `unsupported` result carries only a reason. A single unmappable or unsupported plan stops the comparison.

The direct `recommendPayment` call throws `TypeError` on malformed candidates or mismatched recipient counts. Clear the full result on any error, edit, retry or account change. If a worker runs the comparison, discard stale replies and terminate it when the draft changes. Never auto-select, sign or broadcast based on a recommendation. Review the exact plan again in the wallet. Keep all candidates, differences and results out of storage, analytics and logs.

See the [runnable example](examples/recommend.mjs) for both APIs.

## Wallet integration

Derive a fresh summary from the wallet’s selected inputs, recipients and change before signing. Keep transactions, addresses, keys, memos, amounts, balances and account identifiers out of the preview. Invalidate the result as soon as the proposal changes, including on retries. On invalid input or engine failure remove the result and explain that the review is unavailable. A review does not authorize or validate a payment.

Each summary describes one mainnet transaction. Supply 1–64 input classes, 1–64 recipient classes in display order, and 0–64 change classes. An empty change list means there is no change. Use `["unknown"]` if you cannot tell. Allowed classes are `ironwood`, `sapling`, `orchard` (legacy pool), `transparent`, `pqTransparent`, `shielded` (pool unknown) and `unknown`. Resolve the actual pool independently of the address receiver type. Handle multi-step proposals outside this one-step model.

| Response | Interpretation |
| --- | --- |
| modeled | The simplified visibility model covers these classes. Confirm the full plan in the wallet. |
| partial | Some input is unknown or the model cannot safely isolate an amount. Surface the missing information. |
| restricted | The described route conflicts with a modeled pool restriction. Stop showing the ordinary preview and recheck the plan. |

A public sender means at least one source address is public. Read each recipient’s address and amount separately. Change entries describe address exposure. Public amounts are readable directly. Inferable amounts follow from net pool changes under the stated assumptions. Hidden refers only to the modeled on-chain field. Correlation, fees, timing and disclosures outside the chain still matter. No assessment proves consensus validity, wallet support or quantum security.

### Match payments to wallet rows

Use `createWalletPreview()` when the wallet stores payments by index. Create one `WalletPreview` per open draft. Call `edit()` and hide the previous report **before** rebuilding the plan, even when only the fee changes. Each returned function accepts one `WalletPlan` and runs at most once.

```ts
import { createWalletPreview, type WalletPlan } from "@quantumlens/core";

const preview = createWalletPreview();
const review = preview.edit();
const plan: WalletPlan = {
  network: "mainnet",
  steps: [
    {
      kind: "payment",
      inputs: ["ironwood"],
      displayOrder: [9, 2],
      payments: [
        { index: 2, pool: "transparent" },
        { index: 9, pool: "ironwood" },
      ],
      change: [{ pool: "ironwood", ephemeral: false }],
    },
  ],
};
await review(plan);
const current = preview.state;
if (current.kind === "ready") {
  // Recipient 0 describes payment 9. Recipient 1 describes payment 2.
  const { status, recipients } = current.assessment;
}
preview.clear(); // On draft close or account change.
```

Use nonnegative safe integers as local payment indices. Each index must occur exactly once in both `payments` and `displayOrder`. Keep each list within 64 entries. Use `change: []` only when the wallet confirms there is no change. For ordinary change with an unknown pool, use `{ pool: "unknown", ephemeral: false }`.

Read a fresh `WalletPreviewState` after each transition. Only `ready` carries an assessment. Handle its status using the table above. Show no report while `editing` or `pending`. A new edit or `clear()` discards late results and errors. Clearing returns the preview to `idle`.

| State and reason | Wallet behavior |
| --- | --- |
| `error` · `input` | Rebuild the plan. Empty steps, missing or duplicate indices and unmatched rows are invalid. |
| `error` · `engine` | Offer a fresh retry. Keep adapter exceptions private. |
| `unsupported` · `multiStep` | The SDK cannot combine multiple steps into one verdict. Never silently select the first step. |
| `unsupported` · `linked` or `internal` | Represent a single such step as `{ kind: "linked" }` or `{ kind: "internal" }`. Use the wallet’s separate review flow. |
| `unsupported` · `ephemeral` | A change entry has `ephemeral: true`. Keep that output in the plan and skip the ordinary preview. |

For worker integration, pass a trusted `assess(summary: Proposal, signal: AbortSignal)` callback returning an `Assessment` or a promise for one. It receives copied pool lists with recipients in display order. Payment indices stay in the wallet. A new edit or clear aborts the pending signal and releases the caller even if the worker never replies. The adapter must stop its worker on abort. The [runnable example](examples/wallet-preview.mjs) uses a controlled promise to show what happens if a reply still arrives.

### Preview a pool-only proposal

Create one `createProposalPreview()` per open draft. Call `edit()` at the start of **every** edit or retry, even if the same pool names will appear again. Remove the displayed report immediately, before waiting for a replacement summary. The returned function belongs to that edit and can run once.

```ts
import { createProposalPreview } from "@quantumlens/core";

const preview = createProposalPreview();
const review = preview.edit();
// The old report is gone. Build a fresh, pool-only summary for this edit.
await review({ inputs: ["sapling"], recipients: ["ironwood"], change: [] });
const current = preview.state;
if (current.kind === "ready") {
  // Handle modeled, partial and restricted separately using the table above.
  const { status, recipients } = current.assessment;
}
preview.clear();
```

Read `preview.state` again after each transition. It is a snapshot. Only `ready` includes an assessment. `editing` waits for a new summary and `pending` waits for the engine. An `error` carries only `input` for a malformed summary or `engine` for a failure or invalid reply. Start a fresh edit to retry. Call `clear()` to return to `idle` when a draft closes, the account changes or the wallet abandons a rebuild.

The default reviewer runs `assessProposal` locally. For a worker, pass a trusted adapter of type `(summary: Proposal) => Promise<Assessment>`. Match each response to its original request inside the adapter. A newer edit or clear discards late results and exceptions. The adapter owns worker termination. The preview keeps no proposal history and never signs a transaction.

Run `node node_modules/@quantumlens/core/examples/preview.mjs` with Node 22 or later. This synthetic example delays one result, repeats an edit with the same pools, checks partial and restricted outcomes and clears the draft. It exits silently on success.

## Wallet pool review

Use the in-process API when possible. Derive a minimal snapshot from the account the user selected. Never spread a wallet object or a backup into the snapshot. Invalidate the result on account changes, sync changes or balance updates.

```ts
import { assessWallet, type WalletSummary } from "@quantumlens/core";

const summary: WalletSummary = {
  schemaVersion: 1,
  network: "mainnet",
  syncComplete: true,
  pools: {
    transparent: true,
    sapling: true,
    orchard: null,
    ironwood: true,
    sprout: false,
  },
};

const { status, unknown, findings, examples } = assessWallet(summary);
```

Set a pool flag to true if the wallet reports funds there and false for a known zero balance. Use null for an unavailable or combined balance. Include both ordinary and PQ transparent funds in the transparent flag. Orchard refers to the legacy pool, independent of receiver type. If the wallet cannot distinguish it from Ironwood, leave both unknown.

| Status | Wallet behavior |
| --- | --- |
| syncRequired | Sync is incomplete or unknown. Suppress pool findings and payment examples. |
| partial | Keep unknown categories visible. Examples cover supported sources explicitly reported present. |
| reviewed | Every flag has an answer. This does not certify balances, spendability, readiness or safety. |

Each example calls the Rust proposal engine for a single source, one Ironwood payment and no change. The output shows modeled on-chain visibility. [ZIP 219](https://zips.z.cash/zip-0219) covers Sapling inflows and [ZIP 2006](https://zips.z.cash/zip-2006) covers the old Orchard pool. Sprout has no payment example under [NU7](https://zips.z.cash/zip-0259). These examples do not recommend moving funds.

### Optional exchange file

The experimental `.qlens.json` format uses the object above. All fields are required. No extra fields, duplicate keys or escaped strings are allowed. The file is ASCII JSON up to 4,096 bytes. Use `encodeWalletSummary(summary)` for a user-requested export. The encoder and reviewer throw a generic TypeError on invalid input. Check file size before reading. `parseWalletSummary(text)` returns a summary or null. Clear previous results on failure.

The plaintext flags are sensitive. A file cannot prove identity, freshness or integrity. Do not log, automatically save or transmit it. Run `node node_modules/@quantumlens/core/examples/pools.mjs` to verify the synthetic fixture and inspect [example.qlens.json](examples/example.qlens.json).

## Migration simulator

`simulateMigration` models one shielded transfer to yourself from Sapling or older Orchard into Ironwood. Use fictional ZEC balances. The simulator runs locally without reading a wallet, constructing a transaction or moving funds.

```ts
import { type MigrationInput, type MigrationResult, simulateMigration } from "@quantumlens/core";

const example: MigrationInput = {
  source: "sapling",
  sourceBalance: "1.00",
  ironwoodBalance: "1.50",
  amount: "1.00",
  logicalActions: 4,
};
const result: MigrationResult = simulateMigration(example);
```

The gross `amount` includes the fee. Here the source falls to 0.00 ZEC. After a fee of 0.00004 ZEC, Ironwood receives 0.99996 ZEC and rises to 2.49996 ZEC. Run `node node_modules/@quantumlens/core/examples/migration.mjs` to verify the example. It exits silently on success.

Use plain decimal strings with an integer part, an optional decimal point and up to eight fractional digits. Omit signs, spaces, unnecessary leading zeros and grouping separators. The SDK calculates in integer zatoshis and returns strings with two to eight fractional digits. Invalid inputs return only `{ kind: "invalid", reason }`. Clear any previous preview on failure.

| Reason | What to check |
| --- | --- |
| `input` | Supply exactly the five fields above. Use `"sapling"` or `"orchard"` and the number 4, 6 or 8 for total logical actions. |
| `sourceBalance`, `ironwoodBalance`, `amount` | Check the named decimal. Only the starting Ironwood balance may be zero. |
| `supply` | The two starting balances together must stay within 21 million ZEC. |
| `overBalance` | The gross debit cannot exceed the source balance. |
| `fee` | The debit must leave a positive credit after the fee. |

The post-NU8 mainnet example assumes the [ZIP 317](https://zips.z.cash/zip-0317) revision 2 rate of 1,000 zatoshis per logical action. Each preset exceeds the two-action floor. The count is illustrative. A wallet determines the actual transaction structure and fee.

Only pool names reach the Rust proposal engine. With one Ironwood recipient and any change in the source pool, both addresses stay hidden, the fee is public and the net pool changes reveal the amount. Moving everything at once can expose the whole source balance. The model assumes a net outflow from [Sapling](https://zips.z.cash/zip-0219) or [older Orchard](https://zips.z.cash/zip-2006). For Orchard change, it assumes the spent note and its paired output share an expanded receiver. The SDK cannot verify this condition or establish spendability.

## Public mainnet upgrade reference

```ts
import { assessMainnet, reviewedOn } from "@quantumlens/core/upgrades";

const check = assessMainnet(3685000, "42e13092");
console.log(check.reference?.name, check.comparison, reviewedOn);
```

This separate entry point needs no WASM or network. Supply a mainnet block height and optionally the reported branch ID **for that same block**. The height must fit an unsigned 32-bit integer. The branch must be eight hexadecimal digits with an optional 0x prefix. Invalid input throws. The result uses the latest listed activation at or below the supplied height.

| Comparison | Meaning |
| --- | --- |
| match | The supplied ID agrees with the listed upgrade. |
| mismatch | The ID differs. The reference may be outdated or the observation inaccurate. |
| unavailable | The caller supplied only a height in the covered period. |
| unlisted | The height precedes the first listed activation. The reference is null. |

The read-only `mainnetUpgrades` array lists [NU8](https://zips.z.cash/zip-0280), [NU7](https://zips.z.cash/zip-0259) and [NU6.3](https://zips.z.cash/zip-0258), newest first. Check `reviewedOn` and refresh the software before relying on newer upgrades. This helper cannot establish wallet compatibility, synchronization or consensus. Never use it to pick a branch for signing.

## Other exports

- `inspectAddress(address)` returns decoded metadata or null. A successful decode does not establish ownership.
- `inspectPaymentOptions(address)` lists hypothetical choices. Check the limitation and each option’s restrictedSources before rendering bySource. Unified Addresses can support multiple receivers.
- `simulateTransaction({from, to, amount?})` models a single recipient without cross-pool movement or additional public outputs. Supply an optional decimal string with at most eight fractional digits.
- `checkReadiness({synced, nu8, ironwood, pqReceive})` accepts booleans or null. Results are prompts based on self-reported features.

Invalid proposal and readiness summaries raise TypeError. Invalid decimal amounts in `simulateTransaction` raise RangeError. Never log inputs or raw exceptions. Pin a reviewed commit and read the [compatibility policy](https://github.com/GeorgeBacky/QuantumLens/blob/main/docs/SDK_COMPATIBILITY.md) and [wallet integration guide](https://github.com/GeorgeBacky/QuantumLens/blob/main/docs/WALLET_INTEGRATION.md) before upgrading. Include the platform declarations for `URL` and `AbortSignal`, such as Node, DOM or Web Worker types.

## Rules and provenance

The [Zcash Foundation NU8 announcement](https://forum.zcashcommunity.com/t/nu8-is-live-post-quantum-signatures-arrive-on-zcash-mainnet/60258/1) describes the Sapling net deposit restriction and transparent PQ support. [ZIP 2006](https://zips.z.cash/zip-2006) covers the old Orchard pool. [ZIP 316](https://zips.z.cash/zip-0316) describes receiver choice. Review [Zcash privacy guidance](https://zcash.readthedocs.io/en/latest/rtd_pages/privacy_recommendations_best_practices.html) for the limits of on-chain analysis.
