# QuantumLens Privacy Review for Zingo PC

This private integration targets [Zingo PC 3.1.2 build 212](https://github.com/zingolabs/zingo-pc/tree/fd14d635e531de5ea1aebf51dde06e0f7daa2a5a).
It changes a separate checkout. It never patches an installed wallet. Zingo has not reviewed, adopted or distributed this build.

Start with the [review draft](REVIEW.md), [external audit scope](AUDIT.md) or [Windows x64 instructions](windows/README.md). The desktop preview replays six sanitized reports. The separate [signing procedure](regtest/SIGNING.md) connects a disposable native wallet to local regtest indexers.

## What users see

Send and the dashboard's Quick Send share one confirmation screen. After Zingo checks the recipient names, the screen shows the wallet's proposed fee, total and a **QuantumLens Privacy Review**. The panel explains which recipient addresses and amounts may be visible on the blockchain. It also covers the sender address, change addresses and fee. The form's early estimate is replaced by the proposal review at confirmation.

| Result | Confirmation behavior |
| --- | --- |
| Modeled | Review the fields before using Zingo's existing confirmation button. |
| Partial or unsupported | Check the warning explicitly to continue. Split memos that produce extra outputs also require this step. |
| Restricted | Confirmation stays disabled. Return to the form to change the payment. |
| Missing, expired or malformed preview | Confirmation stays disabled. Request a fresh review. |
| Different proposal after authorization | Stop and show a new review. A second confirmation and authorization are required. |
| Sync could not be confirmed stopped | Do not call native confirmation. Wait for sync and start a fresh review. |
| Lost response after calling confirmation | Display an unknown payment status and offer History. Never assume that the payment failed. |

The model applies at NU8 on mainnet. Regtest is marked as a simulation. Testnet and earlier activation heights have no visibility estimate. A hidden address describes what appears on chain. It does not imply anonymity against a counterparty, a network observer or someone with access to the device.

## Trust boundaries

- The Electron client sends the normal ordered payments to Zingo's native process. The fee query and preview call `preview_send` without storing a spendable proposal or pausing sync.
- The [shared adapter](../zingo/quantumlens.rs) passes only input, recipient and change pool categories to the [Rust SDK](../../crates/quantum-core/src/proposal.rs). No raw addresses, amounts, memo text, note references, wallet keys or review IDs enter the SDK. No web service, analytics or new storage is involved.
- The wallet retains one comparison record in memory for up to five minutes. It contains the original payments and full selected plan. The renderer receives a random reference, fee and public assessment fields. Edits, cancellation, wallet replacement and expiry invalidate the review. The renderer stops offering confirmation after 290 seconds. Process memory is not guaranteed to be securely erased.
- The main process binds the existing authorization to the originating renderer and review reference. The authorization expires after two minutes and can be consumed only once. The existing Zingo setting determines whether a device prompt appears. The acknowledgment for a limited estimate is a renderer control.
- Under its exclusive wallet lock, Rust checks the exact request, fee and report, recreates the proposal, then compares the ordered steps, selected inputs, payment pools, change, memo data, anchors, target height, transaction version, confirmation policy and fee parameters. A new block alone can require another review. The existing signing path runs only after a match. An ambiguous send failure calls for checking transaction history before any manual retry.
- Only ordinary sends receive a privacy assessment. The renderer reserves the sync stop, spend and restart sequence as a unit. The native reviewed confirmation checks again that sync has stopped. A compromised wallet or renderer is outside this trust model.
- Shield fee lookups call `preview_shield` without creating or clearing a stored proposal. Electron reserves a pending proposal for its originating window, rejects overlapping writes and invalidates grants on wallet changes. A bare confirmation needs a matching legacy proposal. Review and shield authorization cannot substitute for each other.

## Reproduce the offline trial

Use an isolated Linux development environment with Git, Node 22.18, Yarn Classic 1.22.22, Rust 1.99, CMake and the upstream native build dependencies. From the QuantumLens checkout, prepare a new directory outside the repository. An optional second argument can point to an existing Zingo PC source repository containing the pinned commit.

```sh
node --test integrations/zingo-pc/prepare.test.mjs
trial=$(mktemp -d)
node integrations/zingo-pc/prepare.mjs "$trial/desktop"
cd "$trial/desktop"
yarn install --ignore-scripts --frozen-lockfile --non-interactive
cp src/swap/swapKitSecrets.copy.ts src/swap/swapKitSecrets.ts
node --test scripts/quantumlens-ipc.test.js
node node_modules/typescript/bin/tsc --noEmit
export CARGO_PROFILE_DEV_DEBUG=0 CARGO_PROFILE_TEST_DEBUG=0 CARGO_PROFILE_TEST_OPT_LEVEL=0
cd native
cargo fetch --locked --target x86_64-unknown-linux-gnu
cargo test --frozen --lib --features zingolib/runtime-sapling-params,quantumlens-fixtures quantumlens -- --test-threads=1
cargo build --frozen --features zingolib/runtime-sapling-params
cp target/debug/libzingolib_native.so ../src/native.node
cd ..
node scripts/test.js --watchAll=false --runInBand --silent
node scripts/stage-ses.js
GENERATE_SOURCEMAP=false node --max-old-space-size=6144 scripts/build.js
```

Dependency installation and fetching need network access. The funded test uses Zingolib's synthetic wallet with no indexer. A synthetic Ironwood note funds a 0.25 ZEC transparent payment. The test verifies a fresh quote, rechecks the proposal, discards it before signing, rejects reuse, then rejects a one-zatoshi edit. To see the sanitized result, run the same Cargo test command with `funded_offline` in place of `quantumlens` and add `--nocapture` after `--`. The test feature is omitted from the native build.

The [workflow](../../.github/workflows/zingo-pc.yml) checks the selected UI suites, IPC handlers, native proposal tests and renderer build. The files under `overlay/` use Zingo's TypeScript, CSS, ESLint and Rust conventions. The patch touches existing files. The preparation script copies only the listed additions, the shared adapter and the native SDK sources. See the [upstream license](LICENSE.zingolabs) and the [native crate manifest](https://github.com/zingolabs/zingo-pc/blob/fd14d635e531de5ea1aebf51dde06e0f7daa2a5a/native/Cargo.toml) for the ISC declaration.

## Release limits

Use only public test vectors, isolated regtest rewards or synthetic data. The desktop trials use debug modules with runtime Sapling parameters, a placeholder swap configuration and English review text. The IPC tests substitute the device prompt. Only the opt-in signing harness submits transactions, exclusively to the two isolated local fixtures. Signed installation, real device prompts, packaged end-to-end spending and interactions with migration and swap recovery remain separate checks. No real funds, signed installer or upstream release are part of the trial.
