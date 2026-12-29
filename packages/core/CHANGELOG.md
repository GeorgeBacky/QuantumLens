# SDK changelog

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
