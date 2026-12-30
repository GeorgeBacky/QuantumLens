# QuantumLens in Zkool

The [Flutter patch](flutter.patch) displays a local privacy review in **Send → Transaction**. It uses the [Rust patch](native.patch) to review the selected plan, bind the result to the unsigned payment and pass the same payment to Zkool's software signer. This is a source integration for [Zkool 6.42.0 at `56c26ec3`](https://github.com/hhanh00/zkool2/tree/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d). No upstream adoption, independent audit or binary distribution is implied.

<p align="center"><img src="review.png" width="330" alt="Zkool transaction screen showing the funding address, recipient amount, change and public fee"></p>

The illustration uses the actual Flutter widgets, a dark theme and invented values from a widget test. The signing tests spend a synthetic transparent input. One pays a transparent address. The other pays an Ironwood receiver and checks the warning that the recipient address is hidden while the amount may be inferred. Neither case spends a shielded note.

## Review and sign locally

1. The form captures a payment attempt and discards a late plan if its input, screen or wallet has changed. Rust resolves inputs, receivers and change through the pinned planner. The [adapter](quantumlens.rs) passes pool lists to QuantumLens. Keys, addresses, amounts, memo bytes and transaction identifiers stay in the wallet.
2. The wallet builds the unsigned PCZT package and registers a digest of its complete serialization, the wallet coin, account and exact review. Each open wallet holds at most 16 pending entries in memory, expiring after 10 minutes. A random single-use handle links the confirmation screen to that entry. This check grants no wallet permissions.
3. Flutter displays the sender, recipient and change notices in payment order. The wallet's transaction outputs are grouped by pool. A partial, restricted or unavailable assessment requires acknowledgement. Do not treat that acknowledgement as proof of consensus validity. The wallet still decides whether it can sign.
4. Sign and save and the ordinary send path both consume the reviewed package before calling the existing signer. A changed, discarded, expired or reused package cannot silently fall back to another signer. After a failed attempt, prepare a new payment. A replaced or locked local review cannot start an export or broadcast when the signer returns.
5. The end-to-end test stops at a signed package kept in memory. It never submits a transaction. The real wallet's send button can broadcast after confirmation. Never point a development build at a live wallet or use real funds to run these tests.

The integrated review covers standard local software-wallet ZEC payments on the modeled NU8 mainnet branch. The tests use fictional chain data for this context. Imported packages, hardware and group workflows show coverage limitations. The SDK cannot validate a hardware display or replace the wallet's PIN, key or signer policy. The comparison example below exercises two funding options in the planner only. The confirmation screen reports the selected plan and never switches funding automatically.

## Reproduce the full integration

Use a disposable Linux x86-64 build environment. The tested host was Ubuntu under WSL. Allow space for the Flutter SDK, Cargo cache, native builds and optional desktop bundle. Install Git, Node.js 22.18+, Python 3 with SQLite, a C/C++ toolchain, Clang, CMake, Ninja, pkg-config, OpenSSL and udev development headers, Protobuf, Rust with rustup and Flutter 3.50.4. The desktop build also needs GTK 3 development files. The [code generator](https://github.com/fzyzcjy/flutter_rust_bridge/releases/tag/v2.12.0) must match Zkool's bridge version.

```sh
rustup toolchain install 1.99.0 --profile minimal --component rustfmt
cargo +1.99.0 install --locked --version 1.0.132 cargo-expand
cargo +1.99.0 install --locked --version 2.12.0 flutter_rust_bridge_codegen
flutter precache --linux
```

From the QuantumLens repository root, prepare a new wallet directory. The script refuses to reuse an existing directory. To use a local Git repository containing the pinned Zkool commit, append its path to the Node command. The source checkout remains untouched.

```sh
root="$PWD"
work=$(mktemp -d)
node integrations/zkool/wallet.mjs "$work/zkool"
cd "$work/zkool"
bash "$root/integrations/zkool/check-wallet.sh"
flutter build linux --debug --no-pub
```

[Preparation](wallet.mjs) copies the reviewed SDK sources and license into a fresh wallet checkout and updates the two local package entries in its lockfile. Only this native copy uses Zkool's existing Zcash protocol and address forks at 0.12.0 and 0.15.0. Its WebAssembly dependency section is omitted. The public SDK and registry manifests retain their own dependency versions. The [test script](check-wallet.sh) generates the Rust and Dart bindings, checks that the lockfiles remain stable and runs the following suites.

| Test boundary | Evidence |
| --- | --- |
| Native Rust | Seven focused cases include wallet and account isolation, mutation, expiry, cancellation, concurrent consumption, capacity, Ironwood classification and verification of the transparent input signature for both destinations. |
| Flutter screens | Twenty-five review cases use a fake signer, plus thirty existing send and PIN tests. They exercise labels, large text, warnings, relocking, stale results and duplicate actions. |
| Flutter to Rust | Two tests run for each destination with the built native library. They create an empty wallet database in a temporary directory, seed only a public test fixture, and use a loopback server for chain height and empty tree states. The server closes before signing. The second test uses the real confirmation screen with an in-memory destination for the signed file. |

Dependency installation and code generation may require network access. The native integration test uses Python to prepare the empty test database. Run it only through the dedicated harness. The real bridge tests are opt-in through `QUANTUMLENS_NATIVE_LIB`, set by the script. Confirm both tests ran with `QUANTUMLENS_SHIELDING` set to false and again with it set to true. Keep the [Zkool MIT notice](LICENSE.zkool) with the patches.

## Lightweight planner trial

This local prototype runs [Zkool's note selector](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/solve.rs#L759-L962) on synthetic ZEC payments and calls the [native SDK](../../crates/quantum-core/src/review.rs) before signing. It targets [Zkool at `56c26ec3`](https://github.com/hhanh00/zkool2/tree/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d), a separate wallet from Zingo. No upstream submission, adoption or endorsement is implied. No wallet installation, funds, keys, node, signing or broadcast are involved.

### Run the trial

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

### Compare two ways to fund the same payment

The pre-signing comparison runs the selector twice for one synthetic [`PaymentRequest`](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/plan.rs#L267-L284). Each run pays the same Ironwood recipient 0.25 ZEC with the same memo. One run offers a transparent coin, the other an Ironwood note.

| Funding | Sender | Payment amount | Change address |
| --- | --- | --- | --- |
| Transparent | Public | Inferable | Public |
| Ironwood | Hidden | Hidden | Hidden |

The [recommendation engine](../../crates/quantum-core/src/recommendation.rs) prefers Ironwood at index 1. Reversing the candidates changes the winning index to 0. The adapter checks both plans against the original request in payment order, including destination, amount, text and byte memos, source and destination pool constraints, and requested version. It requires the same resolved recipient pools and fee rate, and excludes recipient-paid fees. Only pool categories reach the SDK. Actual fees must be reviewed separately.

The wallet must produce both plans in the same session for the same account, network and target height. `PlanOutputs` cannot establish those facts on its own. The comparison never switches funding, modifies a plan or approves spending.

### Planner boundary

Zkool [prepares and signs in separate functions](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/api/pay.rs#L48-L85). Its [display outputs](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/mod.rs#L401-L414) lack a change marker. The [adapter](quantumlens.rs) instead borrows the [selected plan](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/plan.rs#L362-L387) while change is still explicit. The wallet patch adds a review in the planning function used by [`plan_transaction`](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/plan.rs#L1065-L1098) just after planning and checking version support.

```rust
let privacy = super::quantumlens::review(network, height, mode, request.recipients.len(), &plan);
```

- Each candidate must be one standard ZEC plan for the mainnet NU8 branch. The height is the planner's target block. An unknown-height sentinel, inactive Ironwood, migration, issuance and special shielding mode return an error.
- Read only [consumed inputs](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/plan.rs#L924-L931), preserve [recipient order](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/plan.rs#L959-L984) and include [change only when positive](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/plan.rs#L1387-L1409). Reject unresolved pool choices, zero payments, other assets, aggregate post-quantum destination flags and ambiguous post-quantum change. The adapter checks sums locally. Only three pool lists enter the SDK.
- Treat errors as unavailable. Clear stale results on edits, cancellation, failure or replacement. Never authorize a payment from a review. The lightweight trial ends before transaction assembly. The wallet patch above adds the binding, invalidation and Flutter notices.

### What the lightweight trial compiles

The local Cargo package is `quantum-core`. Rust code imports `quantum_core`. The test workspace points its library at [the SDK's source](../../crates/quantum-core/src/lib.rs) and uses the root lockfile. Run preparation again after manifest or lockfile changes.

[Preparation](prepare.mjs) creates an ignored Cargo workspace under `integrations/zkool/target/trial` using the current SDK source and lockfile. It extracts the upstream `PlanOutputs`, `PlanMode`, `InputNote`, `Recipient`, `RecipientState` and [pool mask](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/pool.rs#L5-L64) definitions, the solver, [input pricing](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/fee.rs#L144-L277) and selected planner statements for spend markers, totals, change and plan construction. Source attribution is [MIT, © 2026 Hanh Huynh Huu](LICENSE.zkool).

The [fixture](trial.rs) supplies already resolved recipient pools and synthetic notes. It omits network and database access, address decoding, tracing, Flutter, and transaction assembly. Two unused types for asset issuance and Orchard note versions are placeholders. The standard transparent output size is [34 bytes](https://github.com/zcash-shielded-assets/librustzcash/blob/179557d4d93f3c263db2308b8ef5d248e37a30f7/zcash_primitives/src/transaction/fees/zip317.rs#L125). Tests use the SDK's `zcash_protocol` 0.12.1 network parameters. [Zkool pins a fork at 0.12.0](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/Cargo.lock#L15563-L15565) with the [same mainnet NU8 height of 3,685,000](https://github.com/zcash-shielded-assets/librustzcash/blob/179557d4d93f3c263db2308b8ef5d248e37a30f7/components/zcash_protocol/src/consensus.rs#L417). The full wallet tests above exercise the pinned fork separately.
