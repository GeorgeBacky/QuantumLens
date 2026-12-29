# QuantumLens in Zingo CLI

This opt-in trial adds a local privacy report to a successful Zingo `send` proposal. It uses [Zingolib at 4f38ffdb](https://github.com/zingolabs/zingolib/tree/4f38ffdbd2fd127bb693582b0df5ca66e5b6e74c) and the [native Rust SDK](../../crates/quantum-core/src/proposal.rs). The website uses the same Rust rules through WebAssembly. Zingo needs no browser, npm package or QuantumLens server. See [wallet selection](SELECTION.md).

**Private prototype.** This patch has not been submitted to or endorsed by Zingo. Use the synthetic trials below. Keep real funds, seed phrases, keys, wallet files, accounts and live endpoints out of this build.

## Reproduce the offline trial

Start at the QuantumLens root on Linux or Ubuntu under WSL. Use Git, Node.js 22.18 or newer, rustup, a C/C++ toolchain, CMake, pkg-config, SQLite and OpenSSL development headers. Preparation fetches the pinned public commit and build dependencies. It creates a new directory outside the repository. To use a local Zingolib checkout as the source, append its absolute path to the Node command.

```sh
node --test integrations/zingo/prepare.test.mjs
trial="$(mktemp -d)/zingo"
node integrations/zingo/prepare.mjs "$trial"
cd "$trial"
export RUSTUP_TOOLCHAIN=1.99.0
rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal
cargo fetch --locked --target x86_64-unknown-linux-gnu
```

Once dependencies are available, disconnect networking for the exercise. The `runtime-sapling-params` feature avoids fetching proving parameters. These commands exercise only the local proposal path. The default upstream test suite has a broader scope.

```sh
export CARGO_PROFILE_TEST_OPT_LEVEL=0 CARGO_PROFILE_TEST_DEBUG=0 CARGO_PROFILE_DEV_DEBUG=0
cargo test --frozen -p zingolib-cli --lib --features zingolib/runtime-sapling-params send_proposes_offline
cargo test --frozen -p zingolib-cli --lib --features quantumlens,zingolib/runtime-sapling-params -- quantumlens:: send_proposes_offline --nocapture --test-threads=1
cargo build --frozen -p zingolib-cli --features quantumlens,zingolib/runtime-sapling-params --bin zingolib-cli
```

Expect one upstream test with the feature off. With it on, expect that same test and nine additional tests. Six of those drive the upstream command parser, dispatcher and in-memory light wallet using Zingo's public fixture and fabricated funds. Zingo derives its own temporary test keys. Three tests construct native proposals directly without keys. No test above signs or broadcasts a transaction.

The preparation script copies three Rust source files unchanged. It omits the final wasm32 dependency table from the native manifest to keep Zingo's browser dependency versions pinned. The [patch](cli.patch) adds the local dependency, test dependencies already present in the lockfile, the hook and tests. The feature is off by default. To return to the original behavior, omit `quantumlens` from the build. The original checkout stays untouched.

## Read a report

The first `fee` is the wallet's original fee in zatoshis. The nested `privacy.fee` describes its visibility. This synthetic example uses an Ironwood input, an Ironwood recipient and Ironwood change.

```json
{
  "fee": 2000,
  "privacy": {
    "model": "mainnet-nu8",
    "scope": "regtest-simulation",
    "status": "modeled",
    "sender": "hidden",
    "recipients": [{ "address": "hidden", "amount": "hidden" }],
    "change": ["hidden"],
    "fee": "public"
  }
}
```

- `public` means visible on chain. `hidden` describes only that field under the model. `inferable` means the amount may follow from pool movements. `unknown` means the summary cannot establish visibility. Change entries describe address exposure.
- `modeled` means the case fits the model. `partial` signals uncertainty. For `restricted`, recheck the route in the wallet. `unavailable` contains only a reason and status. None of these states authorizes spending or guarantees anonymity.
- The NU8 model checks the wallet's target height. Regtest is explicitly labeled as a simulation. Testnet, earlier targets, linked or multi-step transfers including TEX, ephemeral change and oversized plans receive no ordinary verdict. The SDK limits each group to 64 entries.

## Privacy and lifecycle

[The adapter](quantumlens.rs) borrows the exact plan returned by `propose_send`. It reads pool categories from the selected inputs, destination map and proposed change. Both payment maps must have identical ordered ZIP 321 indices. Transparent outputs use a shared public class. Only the ordered pool lists reach the SDK. It receives no addresses, amounts, keys, memo, transaction IDs or indices. A report can itself be sensitive.

Only `send` adds a report. This covers the interactive and one-shot handler. It leaves quick sends, send-all, signing, transmission and the upstream wallet's own storage, network behavior and command history unchanged. Terminal scrollback can retain old output. A failed replacement returns an error and may leave an older proposal pending. Discard old results on every edit or error. Decline any pending proposal before retrying. Never treat a previous report as approval of a new request.

Zingo code excerpts are covered by the [upstream MIT license](LICENSE.zingolabs). OpenAI Codex and its agents assisted with the research, implementation, tests and documentation. Any future upstream contribution needs human review, understanding and disclosure under [Zingo's AI policy](https://github.com/zingolabs/zingolib/blob/4f38ffdbd2fd127bb693582b0df5ca66e5b6e74c/AI_POLICY.md).
