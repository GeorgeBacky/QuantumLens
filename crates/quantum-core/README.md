# quantumlens-core

A native Rust SDK for Zcash wallets. Explain what a payment could reveal on the blockchain before the user signs. The same Rust code supplies the messages in the TypeScript package through WebAssembly.

**Open Source Developer Alpha · Mainnet model · MIT**

The SDK has no independent security audit. Read the [compatibility policy](https://github.com/GeorgeBacky/QuantumLens/blob/main/docs/SDK_COMPATIBILITY.md) before upgrading.

Check the [registry verification guide](https://github.com/GeorgeBacky/QuantumLens/blob/main/docs/REGISTRY.md) before installing. For a verified crates.io release, pin the exact alpha in your wallet's `Cargo.toml`.

```toml
[dependencies]
quantumlens-core = "=0.2.0-alpha.3"
```

Use `quantum_core` in Rust code. The [registry entry matching quantum-core](https://crates.io/crates/quantum_core) belongs to a different project. If you cannot verify a published release, use the [local dependency](#add-the-local-dependency) from a trusted checkout. That workspace package keeps the name `quantum-core`.

The crate includes the MIT license and a copy of the SDK's WebAssembly dependency notices. Check the dependencies resolved for your own native target and features before distributing a binary.

## Run the Rust examples

Use Rust with a native linker. Run these commands from the repository root. The examples use fictional pool categories and need no wallet, browser, Node.js or WebAssembly toolchain.

```sh
cargo test --locked -p quantum-core
cargo run --locked -p quantum-core --example wallet
cargo run --locked -p quantum-core --example recommend
```

The [wallet example](examples/wallet.rs) prints `["hidden","inferable","public","unknown"]`. The [recommendation example](examples/recommend.rs) checks all five decisions. Its last case excludes a restricted plan and keeps the original option numbers.

## Add the local dependency

Adjust the path relative to the wallet's `Cargo.toml`.

```toml
[dependencies]
quantum-core = { path = "../QuantumLens/crates/quantum-core", version = "=0.2.0-alpha.3" }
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

## Compare payment options

Supply 2–8 mainnet proposals for one intended payment. The wallet verifies the same recipients and amounts in the same display order. The engine receives only pool classes.

```rust
use quantum_core::proposal::{Pool::*, Proposal};
use quantum_core::recommendation::{Advantage, Decision, recommend_payment};

let pay = |source| Proposal {
    inputs: vec![source], recipients: vec![Ironwood], change: vec![],
};
let result = recommend_payment(&[pay(Sapling), pay(Ironwood)]).expect("fixed example");
assert_eq!(result.decision, Decision::Recommended);
assert_eq!(result.recommended_index, Some(1));
assert_eq!(result.comparisons[0].right_advantages, [Advantage::RecipientAmount { index: 0 }]);
```

The engine compares funding address exposure, each recipient’s address and amount, and the number of public change outputs. Inferable and directly readable amounts both count as exposed. An option must improve at least one field without exposing more in any other field against each eligible alternative. Check fees separately.

Only `Decision::Recommended` returns a candidate index. `Tie` and `Tradeoff` preserve the alternatives on the shortlist. Any partial assessment produces `Incomplete`. Restricted plans stay in the assessment list but do not participate. If fewer than two modeled plans remain and none are partial, the result is `Insufficient`. Invalid inputs return `None`.

All candidate indices refer to the original slice. If the middle plan of three is restricted, display that restriction separately. The only possible comparison is between indices 0 and 2.

For indexed plans use `wallet::recommend_wallet_payment(&plans)`. Storage order may differ, but each plan must use the same local `display_order`. Handle `WalletPlanError` by clearing all prior suggestions. Never automatically execute a recommended plan.

## Match the wallet's display order

Use `wallet::assess_wallet_plan(&plan)` when local payment indices differ from display positions. Supply one independent `WalletStep::Payment` on `WalletNetwork::Mainnet`. Each payment index must appear once in `display_order`. Supply 1–64 inputs, 1–64 payments and at most 64 change entries. Use `Pool::Unknown` when you cannot determine a pool. An empty change list means the wallet confirmed there is no change.

On success, call `review::explain_assessment(&assessment)` for the current draft. On `WalletPlanError`, remove any old result. A multi-step plan, linked or internal step, or ephemeral change requires a separate wallet review. Run `cargo test --locked -p quantum-core --doc` in the checkout for the indexed example.

## Keep the review local

Derive only pool classes and temporary row indices. Keep keys, addresses, amounts, memos, balances and account IDs inside your wallet. Avoid logging plans, results and errors. Discard old messages on every edit, retry or account change. The SDK cannot authorize a transaction or prove consensus validity. Match the user's approval to the complete current payment in the wallet before signing. Hidden fields do not guarantee anonymity.
