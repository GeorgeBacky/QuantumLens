# quantum-core

A native Rust SDK for Zcash wallets. Explain what a payment could reveal on the blockchain before the user signs. The same Rust code supplies the messages in the TypeScript package through WebAssembly.

**Local alpha · Mainnet model · MIT**

Use a trusted checkout. This release has no independent security audit.

## Add the local dependency

Adjust the path relative to the wallet's `Cargo.toml`.

```toml
[dependencies]
quantum-core = { path = "../QuantumLens/crates/quantum-core", version = "=0.2.0-alpha.2" }
```

## Review one payment

```rust
use quantum_core::proposal::{Pool, Proposal};
use quantum_core::review::{NoticeCode, NoticeScope, review_payment};

let plan = Proposal {
    inputs: vec![Pool::Sapling],
    recipients: vec![Pool::Ironwood],
    change: vec![],
};
let review = review_payment(&plan).expect("fixed example");
assert_eq!(review.notices[0].scope, NoticeScope::Recipient { index: 0 });
assert_eq!(review.notices[0].code, NoticeCode::PoolTransfer);
```

> The recipient’s address is hidden, but the change in pool balances can reveal the amount.

Use `message` for English copy or translate `code`. Transaction notices cover the whole draft. Recipient and change notices use separate zero-based indices. Display `PartialReview` alongside known disclosures. For `RestrictedPlan`, hide the ordinary preview and recheck the plan. On `None` clear the review.

## Match the wallet's display order

Use `wallet::assess_wallet_plan(&plan)` when local payment indices differ from display positions. Supply one independent `WalletStep::Payment` on `WalletNetwork::Mainnet`. Each payment index must appear once in `display_order`. Supply 1–64 inputs, 1–64 payments and at most 64 change entries. Use `Pool::Unknown` when you cannot determine a pool. An empty change list means the wallet confirmed there is no change.

On success, call `review::explain_assessment(&assessment)` for the current draft. On `WalletPlanError`, remove any old result. A multi-step plan, linked or internal step, or ephemeral change requires a separate wallet review. Run `cargo test --locked -p quantum-core --doc` in the checkout for the indexed example.

## Keep the review local

Derive only pool classes and temporary row indices. Keep keys, addresses, amounts, memos, balances and account IDs inside your wallet. Avoid logging plans, results and errors. Discard old messages on every edit, retry or account change. The SDK cannot authorize a transaction or prove consensus validity. Match the user's approval to the complete current payment in the wallet before signing. Hidden fields do not guarantee anonymity.
