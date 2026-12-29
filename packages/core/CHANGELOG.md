# SDK changelog

## Unreleased

- Documented the 0.2 compatibility policy and added checks for both packed ESM entry points, Rust consumers, notice codes and shared privacy cases. Existing SDK signatures and versions are unchanged.

- When restricted plans leave just two modeled options, the summary now makes clear that the comparison covers a subset of the submitted plans. Rankings and original candidate indices are unchanged. The Rust and TypeScript examples both demonstrate this case.

## 0.2.0-alpha.8

- Adds `recommendPayment` and `recommendWalletPayment` for 2–8 alternatives to the same payment. The SDK reports the fields each option protects, preserves original indices and withholds a recommendation on ties, tradeoffs, partial coverage or insufficient eligible options.
- Bundles `quantum-core 0.2.0-alpha.3`. Both TypeScript and native Rust use the same comparison rules. The indexed wallet APIs require identical display rows and compare only ordered pool categories.
- Includes a [runnable example](examples/recommend.mjs) with all five outcomes.

## 0.2.0-alpha.7

- Adds `reviewPayment` for confirmation screens and `explainAssessment` for current preview results. `PaymentReview` and `PrivacyNotice` expose English text, translation codes and row positions. Run the [five-payment example](examples/review.mjs).
- Bundles `quantum-core 0.2.0-alpha.2`. Native Rust wallets can use `review_payment`, `explain_assessment` and `assess_wallet_plan`. The latter matches payment indices to display rows and reports unsupported steps explicitly.
- Tightens direct proposal checks to reject accessors, sparse arrays and extra fields. Only amounts can use `inferable` in an assessment. Preview adapters returning that label for an address now produce an engine error.
- Limits package contents to named build files, examples and documentation.

## 0.2.0-alpha.6

- Adds `createWalletPreview`, `WalletPreview`, `WalletPlan` and `WalletPreviewState`. The preview checks payment indices and returns recipient results in the wallet’s display order. Multi-step plans, linked or internal steps and ephemeral change produce explicit unsupported outcomes.
- Wallet preview adapters receive copied pool lists and an `AbortSignal`. Editing or clearing cancels pending signals and discards late replies. The [synthetic example](examples/wallet-preview.mjs) covers reordering, invalid plans, unsupported cases and cancellation.

## 0.2.0-alpha.5

- Adds `createProposalPreview` for pre-signing reviews. Each edit invalidates the previous result, including a retry with the same pools. The runnable preview example exercises delayed replies, cancellation and errors. Each assessment still models a single transaction.

## 0.2.0-alpha.4

- Adds `simulateMigration`, `MigrationInput` and `MigrationResult` for fictional Sapling or older Orchard transfers to Ironwood. The simulator reports exact balances, an illustrative ZIP 317 fee and on-chain visibility from the existing Rust proposal engine. Includes a runnable example.

## 0.2.0-alpha.3

- Adds `assessWallet`, `parseWalletSummary` and `encodeWalletSummary` for local checks of mainnet wallet pool flags. Includes the v1 fictional sample used by QuantumLens and a runnable integration example. The underlying Rust proposal engine is unchanged.

## 0.2.0-alpha.2

- Adds a dependency-free TypeScript entry point, `@quantumlens/core/upgrades`, for comparing a public mainnet block height and branch with dated upgrade references. The Rust visibility engine remains at 0.2.0-alpha.1.


## 0.2.0-alpha.1

- Adds assessProposal for one mainnet proposal, with per-recipient visibility, change classes, partial and restricted outcomes.
- Adds checkReadiness for locally reported wallet features.
- Adds restrictedSources to payment options. Consumers must check this before offering a payment type.
- The package is a local release candidate. No independent audit has been performed.

## 0.1.0

- Initial workspace-only simulator and address inspection APIs.
