# QuantumLens with Zkool's Rust planner

This local prototype runs [Zkool's note selector](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/solve.rs#L759-L962) on synthetic ZEC payments and calls the [native SDK](../../crates/quantum-core/src/review.rs) before signing. It targets [Zkool at `56c26ec3`](https://github.com/hhanh00/zkool2/tree/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d), a separate wallet from Zingo. No upstream submission, adoption or endorsement is implied. No wallet installation, funds, keys, node, signing or broadcast are involved.

## Run the trial

From the QuantumLens root, use Node.js 22.18+ and the repository's Rust toolchain. Preparation downloads five public source files. To use a local checkout, append its root path to the first command. Both paths verify all five SHA-256 digests after normalizing line endings. Cargo fetch only needs network access if dependencies are missing.

```sh
node integrations/zkool/prepare.mjs
node scripts/cargo.mjs fetch --locked --manifest-path integrations/zkool/target/trial/Cargo.toml
```

Run the tests offline. The `--nocapture` flag prints one synthetic review and one comparison.

```sh
node scripts/cargo.mjs test --frozen --manifest-path integrations/zkool/target/trial/Cargo.toml --example zkool -- --nocapture
```

Expect 14 passing tests. One offers the selector a transparent coin worth 1 ZEC and an Ironwood note worth 0.5 ZEC. Zkool funds a 0.25 ZEC Ironwood payment from the note, charges 2,000 zatoshis and selects 24,998,000 zatoshis of Ironwood change. The unused public coin does not affect the sender assessment. The report shows a hidden sender, recipient, amount and change address, and a public fee. The values stay in the fixture.

Other tests cover transparent outputs, shielding with public change, an exact spend, mixed recipients, Sapling outflows and rejected inflows, a restricted Orchard payment, the NU8 boundary, incorrect network, ambiguous masks, unsupported plans, inconsistent totals and SDK size limits.

## Compare two ways to fund the same payment

The pre-signing comparison runs the selector twice for one synthetic [`PaymentRequest`](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/plan.rs#L267-L284). Each run pays the same Ironwood recipient 0.25 ZEC with the same memo. One run offers a transparent coin, the other an Ironwood note.

| Funding | Sender | Payment amount | Change address |
| --- | --- | --- | --- |
| Transparent | Public | Inferable | Public |
| Ironwood | Hidden | Hidden | Hidden |

The [recommendation engine](../../crates/quantum-core/src/recommendation.rs) prefers Ironwood at index 1. Reversing the candidates changes the winning index to 0. The adapter checks both plans against the original request in payment order, including destination, amount, text and byte memos, source and destination pool constraints, and requested version. It requires the same resolved recipient pools and fee rate, and excludes recipient-paid fees. Only pool categories reach the SDK. Actual fees must be reviewed separately.

The wallet must produce both plans in the same session for the same account, network and target height. `PlanOutputs` cannot establish those facts on its own. The comparison never switches funding, modifies a plan or approves spending.

## Where a wallet would call it

Zkool [prepares and signs in separate functions](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/api/pay.rs#L48-L85). Its [display outputs](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/mod.rs#L401-L414) lack a change marker. The [adapter](quantumlens.rs) instead borrows the [selected plan](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/plan.rs#L362-L387) while change is still explicit. A wallet-side module under `pay` could call it in [`plan_transaction`](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/plan.rs#L1065-L1098) just after planning and checking version support.

```rust
let privacy = super::quantumlens::review(network, height, mode, request.recipients.len(), &plan);
```

- Each candidate must be one standard ZEC plan for the mainnet NU8 branch. The height is the planner's target block. An unknown-height sentinel, inactive Ironwood, migration, issuance and special shielding mode return an error.
- Read only [consumed inputs](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/plan.rs#L924-L931), preserve [recipient order](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/plan.rs#L959-L984) and include [change only when positive](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/plan.rs#L1387-L1409). Reject unresolved pool choices, zero payments, other assets, aggregate post-quantum destination flags and ambiguous post-quantum change. The adapter checks sums locally. Only three pool lists enter the SDK.
- Treat errors as unavailable. Clear stale results on edits, cancellation, failure or replacement. Never authorize a payment from a review. A wallet integration still needs to bind the review to the exact unsigned transaction, invalidate it on changes, and surface the notices in Flutter. This trial ends before building that transaction.

## What actually compiles

The local Cargo package is `quantum-core`. Rust code imports `quantum_core`. The test workspace points its library at [the SDK's source](../../crates/quantum-core/src/lib.rs) and uses the root lockfile. Run preparation again after manifest or lockfile changes.

[Preparation](prepare.mjs) creates an ignored Cargo workspace under `integrations/zkool/target/trial` using the current SDK source and lockfile. It extracts the upstream `PlanOutputs`, `PlanMode`, `InputNote`, `Recipient`, `RecipientState` and [pool mask](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/pool.rs#L5-L64) definitions, the solver, [input pricing](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/fee.rs#L144-L277) and selected planner statements for spend markers, totals, change and plan construction. Source attribution is [MIT, © 2026 Hanh Huynh Huu](LICENSE.zkool).

The [fixture](trial.rs) supplies already resolved recipient pools and synthetic notes. It omits network and database access, address decoding, tracing, Flutter, and transaction assembly. Two unused types for asset issuance and Orchard note versions are placeholders. The standard transparent output size is [34 bytes](https://github.com/zcash-shielded-assets/librustzcash/blob/179557d4d93f3c263db2308b8ef5d248e37a30f7/zcash_primitives/src/transaction/fees/zip317.rs#L125). Tests use the SDK's `zcash_protocol` 0.12.1 network parameters. [Zkool pins a fork at 0.12.0](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/Cargo.lock#L15563-L15565) with the [same mainnet NU8 height of 3,685,000](https://github.com/zcash-shielded-assets/librustzcash/blob/179557d4d93f3c263db2308b8ef5d248e37a30f7/components/zcash_protocol/src/consensus.rs#L417). A full build against that fork remains unverified.
