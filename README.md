<h1 align="center"><img src="docs/quantumlens.png" width="100%" alt="QuantumLens — Pre-signing privacy reviews for Zcash"></h1>

<p align="center">
  <a href="#what-a-wallet-can-show"><strong>Example</strong></a> &nbsp; · &nbsp;
  <a href="#compare-payment-options"><strong>Recommendations</strong></a> &nbsp; · &nbsp;
  <a href="packages/core/README.md"><strong>SDK reference</strong></a> &nbsp; · &nbsp;
  <a href="docs/SDK_COMPATIBILITY.md"><strong>Compatibility</strong></a> &nbsp; · &nbsp;
  <a href="#build-and-run-the-examples"><strong>Quickstart</strong></a> &nbsp; · &nbsp;
  <a href="integrations/zingo-pc/README.md"><strong>Zingo PC</strong></a> &nbsp; · &nbsp;
  <a href="#zkool-confirmation-and-signing"><strong>Zkool</strong></a> &nbsp; · &nbsp;
  <a href="CONTRIBUTING.md"><strong>Contribute</strong></a>
</p>

QuantumLens helps Zcash wallets explain **what a payment could reveal on the public blockchain** before the user signs. The SDK assesses the sender address, each recipient’s address and amount, change addresses and the fee. This review runs locally using only the pool categories selected by the wallet.

A wallet can run the [Rust SDK](crates/quantum-core/README.md) directly or use the [TypeScript SDK](packages/core/README.md), which bundles the same engine as WebAssembly. Both return English messages and codes a wallet can translate. The [web app](#run-the-web-app) lets you explore the model with examples.

**Open Source Developer Alpha** · [`@quantumlens/core 0.2.0-alpha.8`](packages/core/CHANGELOG.md) · [`quantum-core 0.2.0-alpha.3`](crates/quantum-core/Cargo.toml) · [MIT](LICENSE)

Build from source and try the examples with invented payments. This alpha ships source code only. See the [package verification guide](docs/REGISTRY.md) for registry preparation. It has no official npm or crates.io release, wallet installer or independent security audit. Keep real funds and private wallet data out of the examples.

**Try it with Rust** from a terminal with Git, Cargo and a native linker. The demo compares payment options without a wallet, browser or Zcash node.

```sh
git clone https://github.com/GeorgeBacky/QuantumLens.git
cd QuantumLens
cargo run --locked -p quantum-core --example recommend
```

For **TypeScript**, follow the [WebAssembly build steps](#build-and-run-the-examples) and run `pnpm demo:recommend`. To help improve the SDK, start with a [synthetic test case](CONTRIBUTING.md#find-a-starting-point). Report sensitive findings through the [security policy](SECURITY.md#reporting).

## What a wallet can show

A payment can hide both addresses and still reveal the amount. In this example, a single payment moves from Sapling to Ironwood with no change. The public increase in Ironwood’s pool value lets an observer infer the amount.

> **Recipient 1** · The recipient’s address is hidden, but the change in pool balances can reveal the amount.
>
> **Payment** · The transaction fee is public.

After [building the SDK](#build-and-run-the-examples), run `pnpm demo:review` to see five [synthetic plans](packages/core/examples/review.mjs). A wallet can get the same messages with one call.

```js
import { reviewPayment } from "@quantumlens/core";

const { assessment, notices } = reviewPayment({
  inputs: ["sapling"],
  recipients: ["ironwood"],
  change: [],
});

// notices[0].code is "poolTransfer" for recipient row 0.
// notices[1].code is "publicFee" for the transaction.
```

The wallet can render `notices` and use the exact fields in `assessment` for its own UI.

```json
{
  "status": "modeled",
  "sender": "hidden",
  "recipients": [
    {
      "address": "hidden",
      "amount": "inferable",
      "reason": "poolTransfer"
    }
  ],
  "change": [],
  "fee": "public"
}
```

The [JavaScript](packages/core/examples/wallet.mjs) and [Rust](crates/quantum-core/examples/wallet.rs) demos vary the pools to show all four amount labels.

| Input | Recipient | Amount | What a public observer can learn |
| --- | --- | --- | --- |
| Ironwood | Ironwood | `hidden` | No movement between pools exposes the amount. |
| Sapling | Ironwood | `inferable` | The net increase in Ironwood identifies the amount. |
| Ironwood | Transparent | `public` | The output exposes the address and amount directly. |
| Unknown | Ironwood | `unknown` | The model lacks enough information to tell whether the amount can be inferred. |

Read each field separately. In a batch, one amount can be public while another remains unknown. **Hidden** describes a field in this model. Fees, timing, counterparties and network activity can still link payments. The SDK cannot guarantee anonymity, validate spendability or establish consensus validity.

## Compare payment options

Suppose a wallet can fund the same payment from two pools. Both plans hide the addresses. Only one hides the amount in this model.

| Wallet option | Sender | Recipient | Amount |
| --- | --- | --- | --- |
| 1 · Sapling → Ironwood | Hidden | Hidden | Inferable |
| **2 · Ironwood → Ironwood** | Hidden | Hidden | **Hidden** |

```ts
import { recommendPayment } from "@quantumlens/core";

const result = recommendPayment([
  { inputs: ["sapling"], recipients: ["ironwood"], change: [] },
  { inputs: ["ironwood"], recipients: ["ironwood"], change: [] },
]);
// result.recommendedIndex === 1 (the second option)
// result.comparisons[0].rightAdvantages contains { field: "recipientAmount", index: 0 }
```

The [Privacy Recommendation Engine](packages/core/README.md#compare-payment-options) compares 2–8 wallet-provided alternatives locally. It recommends a plan only when it improves at least one field and exposes no more in any compared field than each other eligible plan. If one choice hides the sender and another hides the recipient, the SDK explains the tradeoff and leaves the decision to the user.

The wallet must verify the same payment intent, recipients and amounts, check fees and confirm the exact plan before signing. Run [`pnpm demo:recommend`](packages/core/examples/recommend.mjs) to see all five outcomes.

## Add a review to a wallet

The [wallet integration guide](docs/WALLET_INTEGRATION.md) shows how to order rows, cancel stale previews and handle unavailable comparisons. See the [API compatibility policy](docs/SDK_COMPATIBILITY.md) before upgrading an integration.

1. **Read the selected pools from the wallet’s plan.** A receiver type alone cannot identify the pool. The NU8 mainnet model covers one payment step with 1–64 inputs, 1–64 recipients in display order and 0–64 change entries. Use `[]` for confirmed absence of change and `["unknown"]` when uncertain.
2. **Choose an API for the draft.** Call `assessProposal()` for a snapshot or [`createProposalPreview()`](packages/core/README.md#preview-a-pool-only-proposal) for an editable draft. For indexed payments, [`createWalletPreview()`](packages/core/README.md#match-payments-to-wallet-rows) matches results to display rows and flags unsupported plans such as multiple steps or ephemeral change.
3. **Discard stale results before rebuilding.** With either preview API, call `edit()` and hide the previous report on every change or retry. Run the returned function once. Read the latest `preview.state` and show an assessment only when `ready`. Call `clear()` on account change or close. Stop any worker on cancellation.
4. **Verify the complete transaction in the wallet before signing.** Two plans can have identical pool lists and different recipients or amounts. The wallet must check that the user approved this exact plan. The SDK cannot construct, authorize, sign or broadcast a payment.

| Assessment status | Suggested wallet behavior |
| --- | --- |
| `modeled` | Show the visibility of each field alongside the payment details. |
| `partial` | Identify what remains uncertain. Preserve every `unknown` field. |
| `restricted` | Stop the ordinary preview and recheck the proposed route against the modeled pool restrictions. |

**Keep sensitive data inside the wallet.** The proposal engine needs no keys, addresses, amounts, memos, balances, note references or account identifiers. The indexed preview uses temporary payment indices locally. Assessment requires no node, server or telemetry. Reports can reveal payment structure, so keep them and raw errors out of logs.

### Zingo prototypes

The [Zingo PC integration](integrations/zingo-pc/README.md) adds a review to **Send** and **Quick Send**. The wallet returns a fee, assessment and temporary review ID. After authorization, native code rebuilds and compares the full plan under the wallet lock before calling Zingo’s existing send routine. A changed input or target height can require a fresh review even when the fee stays the same.

An eligible transparent payment also offers **Compare a Unified Address**. Zingo previews a second proposal for the same amount using the full address supplied by the user. The Rust SDK compares on-chain visibility locally. The wallet displays both fees and leaves the original payment unchanged. See the [two unsigned regtest comparisons](integrations/zingo-pc/regtest/comparisons.json).

The [Zingo CLI integration](integrations/zingo/README.md) adds the report to an opt-in `send` proposal. Both prototypes use [the same adapter](integrations/zingo/quantumlens.rs) in separate, pinned checkouts. These independent experiments have no upstream endorsement. Use only synthetic data or isolated regtest rewards.

In the [Windows Hello trial](integrations/zingo-pc/hello/README.md#device-results), a dedicated Electron test app showed the recommended plan. After device approval, Zingo signed a shielded payment on local regtest. A second wallet recovered the note. A separate cancellation test left both local chains unchanged. The SDK supplies the privacy assessment. Zingo handles authorization, signing and submission.

The [Windows x64 replay](integrations/zingo-pc/windows/README.md) displays recorded reports without signing. The separate [regtest runner](integrations/zingo-pc/regtest/SIGNING.md) exercises native signing, mined confirmations, a fresh recipient scan and overlapping shield quotes on two local chains. See the [technical review](integrations/zingo-pc/REVIEW.md) and [external audit scope](integrations/zingo-pc/AUDIT.md) for evidence and outstanding checks.

### Zkool confirmation and signing

The [Zkool integration](integrations/zkool/README.md) shows how the same payment can reveal different details depending on which funds the wallet uses. When a second eligible plan is available, Flutter shows both fees, the privacy differences and the SDK's recommendation. The original stays selected until the user chooses otherwise.

<p align="center"><a href="integrations/zkool/choices.png"><img src="integrations/zkool/choices.png" width="640" alt="Zkool confirmation for a synthetic payment. Ironwood funding hides the amount while transparent funding can reveal it."></a></p>

The wallet binds each review to the exact unsigned payment. Signing or discarding either option invalidates the pair. The Linux tests use Zkool's own software signer with synthetic transparent, Ironwood and mixed inputs. They stop before broadcast. This is a source prototype against a pinned checkout. No upstream adoption or production approval is implied.

## Build and run the examples

Use Node.js 22.18 or newer, pnpm 11.25.0, Rust with rustup and a native linker. The compatibility checks also need `tar`. The [main CI workflow](.github/workflows/verify.yml) uses Node.js 24 and Rust 1.101.0. Run from the repository root.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.131 --locked
pnpm install --frozen-lockfile
pnpm --filter @quantumlens/core build
pnpm demo:wallet
```

The last command prints `["hidden","inferable","public","unknown"]` twice, once from each implementation.

| Command | What it exercises |
| --- | --- |
| `pnpm verify:sdk` | Build, tests, notices, local archives, packed API checks, Rust consumer and benchmarks without browser setup |
| `pnpm test:registry` | Check [npm and crates.io staging](docs/REGISTRY.md) after SDK verification, without publishing |
| `pnpm benchmark:sdk` | Exercise 392 synthetic pool combinations and measure reviews and recommendations after building |
| `pnpm demo:review` | Five payment plans and the messages a user would see |
| `pnpm demo:recommend` | Five decision types and a comparison that keeps the original indices after excluding a restricted option |
| `pnpm demo:wallet-preview` | Indexed payment order, cancellation and unsupported plans |
| `pnpm demo:preview` | Draft edits and late responses |
| `pnpm demo:pools` | [Wallet pool flags](packages/core/README.md#wallet-pool-review) and the [synthetic summary file](packages/core/examples/example.qlens.json) |
| `pnpm demo:migration` | [A fictional migration to Ironwood](packages/core/README.md#migration-simulator) with balances and an illustrative fee |

For a Rust-only example, run `cargo run --locked --example wallet` from the root with a native Rust toolchain. Use the [local Cargo dependency](crates/quantum-core/README.md#add-the-local-dependency). The registry entry matching `quantum-core` belongs to another project. The [SDK guide](packages/core/README.md) covers the input types, failure states, local archive and other exports.

## Run the web app

After installing the build tools and dependencies above, run the full workspace build and start the local server.

```sh
pnpm build
pnpm start
```

Open [QuantumLens](http://127.0.0.1:3000/) or set `PORT` to change the loopback port. For offline use, open `apps/web/out/QuantumLens.html` directly in a modern browser. It bundles the private tools, engine, fonts and graphics. The public network dashboard is separate.

| Local tool | What to try |
| --- | --- |
| [Guide](http://127.0.0.1:3000/guide/) and [simulator](http://127.0.0.1:3000/simulator/) | Compare shielded and transparent endpoints with `simulateTransaction()`. The basic example assumes one recipient and no cross-pool movement between shielded endpoints. Use **Compare payment options** to add recipients and change. |
| [Address inspector](http://127.0.0.1:3000/inspector/) | Decode a public address or QR example locally. `inspectAddress()` reports encoding and receivers. When using `inspectPaymentOptions()`, check `limitation` and each option’s `restrictedSources`. Decoding cannot prove ownership or wallet support. |
| [Wallet analysis](http://127.0.0.1:3000/wallet/) and [readiness](http://127.0.0.1:3000/readiness/) | Review sync status, pool presence and self-reported features. A plaintext summary can be sensitive even without amounts. Never load a wallet backup or key file. |
| [Migration simulator](http://127.0.0.1:3000/migration/) | Compare fictional before-and-after balances. The example uses integer zatoshis and an assumed action count. A wallet determines the actual fee. |
| [Developer playground](http://127.0.0.1:3000/developers/) | Try [out-of-order payments](http://127.0.0.1:3000/developers/#wallet-order) and a [delayed response](http://127.0.0.1:3000/developers/#delayed-reply). |
| [Privacy center](http://127.0.0.1:3000/privacy/) | Run a fixed sample after disconnecting and inspect the page’s network policy. |

The web app has no wallet connection. Address inspection and simulation run locally in short-lived workers. A hosted page request still exposes connection metadata, and the browser, extensions and host remain outside the app’s control. Keep addresses and amounts out of URLs. **Clear session** resets app state without guaranteeing secure memory erasure.

<details>
<summary>Optional public network dashboard</summary>

[Network](http://127.0.0.1:3000/network/) reads a same-origin summary. With `pnpm start`, it uses the snapshot bundled at build time, if present. The private tools work independently of that feed.

- `pnpm start:live` starts the local server and one collector. It requests a fixed [ZecStats.org summary](https://zecstats.org/api) about every two minutes, even without visitors. The provider sees the collector’s IP. Stop it with Ctrl+C.
- `pnpm network:sync` refreshes `apps/web/public/network/summary.json` once for development or the next build.
- `pnpm network:watch` publishes sanitized JSON to the public and export directories for a static host. Serve `/network/summary.json` as JSON without long-lived caching. A dashboard refresh reads the existing summary.

The [upgrade timeline](http://127.0.0.1:3000/network/#upgrades) compares a reported branch at its own height with the [dated mainnet reference](packages/core/README.md#public-mainnet-upgrade-reference). Operators can query a local Zebra mainnet RPC endpoint with `pnpm monitor 8232 --once`, substituting the configured loopback port. These observations cannot establish consensus or wallet compatibility.

Charts and figures adapt [ZecStats.org data](https://zecstats.org/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

</details>

## Development and verification

The [native crate](crates/quantum-core), [ESM package](packages/core), [Next.js app](apps/web) and [Playwright tests](tests) share this workspace. Run `pnpm dev` for development and restart after SDK or worker edits. Use synthetic data. Live reload and development diagnostics use network connections.

```sh
pnpm exec playwright install chromium --only-shell
pnpm verify
pnpm exec playwright install firefox webkit
pnpm test:cross
pnpm test:ux
```

`pnpm verify` runs linting, type checks, Rust and JavaScript tests, the production build, Chromium tests and an isolated preview check.

<details>
<summary>Static hosting and local release artifacts</summary>

Run `pnpm check:preview` to verify a local export. Use `pnpm check:host` for a running local preview or pass an HTTPS origin you control. Compare against the exact local build used for deployment.

Run `pnpm stage:site` to verify a staged copy and create `dist/beta-<id>/site/` with a separate `site.sha256`. Serve only the contents of `site/` with directory indexes and the reviewed response headers. HTML rewriting can invalidate script hashes. Review host logging, caching and any separate dashboard feed before distribution.

`pnpm release:prepare` builds an unsigned offline HTML file and SDK archive in `dist/release/`. Use the two artifacts named in the current `quantumlens-release.json`. Run `pnpm release:check` to compare their digests. A checksum alone cannot authenticate a publisher. See [release verification](SECURITY.md#release-verification).

</details>

## Contributing and license

Read the [contribution guide](CONTRIBUTING.md) and [code of conduct](CODE_OF_CONDUCT.md) before participating. Follow the [security policy](SECURITY.md) to report sensitive issues privately.

Original QuantumLens work is licensed under the [MIT License](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for upstream code, dependencies, assets and data.
