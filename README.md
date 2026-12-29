# QuantumLens

Local Zcash transaction privacy simulator, address inspector and reusable SDK.

## Quick start

Use Node.js 22.18+ and pnpm 11.25.0. CI uses Node.js 24 and Rust 1.101.0. Building the SDK requires a Rust toolchain with a native linker, the WebAssembly target and a matching wasm-bindgen CLI. For a fresh machine with rustup installed, run these commands from the workspace root.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.131 --locked
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Open [the landing page](http://127.0.0.1:3000/), [guide](http://127.0.0.1:3000/guide/), [address inspector](http://127.0.0.1:3000/inspector/), [privacy center](http://127.0.0.1:3000/privacy/), [simulator](http://127.0.0.1:3000/simulator/), [wallet analysis](http://127.0.0.1:3000/wallet/), [wallet readiness](http://127.0.0.1:3000/readiness/), [network dashboard](http://127.0.0.1:3000/network/) or [developer playground](http://127.0.0.1:3000/developers/). Set `PORT` to change the loopback port. To run offline, open `apps/web/out/QuantumLens.html` directly in a modern browser. This single file bundles the private tools, engine, 3D assets and fonts. Rebuild the app to update it. SHA256SUMS.txt provides an unsigned checksum for the HTML file.

The landing page and guide use fixed examples computed by the SDK during the build. Its links use normal document navigation to work under the production network policy. The fixed fragments `#shielded-example` and `#shielding-example` select a preset. The old `/simulator/#inspector` link opens `/inspector/` in the same document. Never put addresses or amounts in a URL. Serve directory indexes for static routes.

Use `pnpm dev` for Next.js development. Restart it after editing the SDK or the worker. Use synthetic data during development. The development server's live reload and error reporting use network connections. The static production build blocks script connections with `connect-src 'none'` except on the separate public network page. HTML rewriters can invalidate the inline script hashes.

## Live Zcash network dashboard

After building, run **`pnpm start:live`** for the loopback server and public feed. Open [Network](http://127.0.0.1:3000/network/). The server requests the same fixed [ZecStats.org summary](https://zecstats.org/api) about once every two minutes while running, even if nobody is browsing. Start one collector per deployment. Stop it with Ctrl+C. The provider sees the collector's public IP, which can be your own when running locally.

| Mode | Data supply |
| --- | --- |
| `pnpm start` | Serves the snapshot bundled into the build at startup, if present. No upstream calls. |
| `pnpm start:live` | Serves the in-memory summary, refreshed independently of visitors. |
| `pnpm network:sync` | Fetches once into apps/web/public/network/summary.json for Next development or the next build. |
| `pnpm network:watch` | Runs a separate publisher for a static file host or local Next development. Writes sanitized JSON to public/network and out/network under apps/web. The static host must reread the file for each request. Set QUANTUMLENS_PREVIEW_PORT to tie the publisher to a local preview's availability. |

For static deployments, serve the updated file at `/network/summary.json` with `application/json` and avoid long-lived caching. Serve the HTML as built. A plain export without a publisher cannot keep itself up to date. Neither the build nor the test suite contacts the provider.

Only the separate dashboard reads that same-origin file. It omits credentials and referrers, refuses redirects, checks once a minute while visible and offers pause and manual refresh. A manual refresh reads the existing summary. It never triggers a provider request. The page has no address input, wallet connection, analytics or persistent state. Network data is excluded from the standalone HTML.

The collector validates source timestamps and pool totals and strips transaction and wallet identifiers. It keeps aggregate metrics, 15 blocks, up to 30 days of flows, up to 90 days of Sapling balances and an optional public branch reading. Both daily series exclude the current UTC day. The height is the latest height from the summary or the accompanying block list. The shielded percentage is the sum of shielded pool balances divided by reported total supply. Missing optional metrics display as unavailable. Delayed observations, refresh failures and data over six minutes old are distinguished from fresh readings. Charts and figures adapt [ZecStats.org data](https://zecstats.org/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

### Network upgrades

The [upgrade timeline](http://127.0.0.1:3000/network/#upgrades) explains [NU6.3](https://zips.z.cash/zip-0258), [NU7](https://zips.z.cash/zip-0259) and [NU8](https://zips.z.cash/zip-0280). Use the date marker to inspect the Sapling pool on the NU8 activation day. Gaps remain empty and daily changes require two consecutive observations. Changes in a public balance cannot identify a transfer’s destination.

The node’s reported chain-tip branch is compared at its own height using `@quantumlens/core/upgrades`. The provider's named upgrade tracker may describe an older event. A match with this dated reference cannot establish independent consensus or wallet compatibility. Pausing, stale data and missing node readings leave the timeline usable without a live comparison. Updating the list requires checking activation heights, dates and IDs against published specifications and releases, updating the reference in `packages/core/src/upgrades.ts`, and testing both sides of each activation. The optional local node monitor uses the same reference.

## Workspace

| Path | Responsibility |
| --- | --- |
| `crates/quantum-core` | Native Rust visibility rules, Zcash address decoder and WASM exports |
| `packages/core` | Typed ESM SDK, Zod input and output checks, exact decimal validation |
| `apps/web` | Next.js App Router, React, Tailwind v4, local shadcn-style UI with Radix, Motion, Zustand, Three.js |
| `tests` | Playwright checks against the static export and standalone file |

No backend, wallet connection, wallet keys, analytics or persistent browser state are needed. Both inspection and simulation use a single-use worker with inline WASM. The address itself never enters the scenario store. Rendering uses endpoint classifications and the text labels show the example amount. Clear session restores the built-in scenario.

## How it works

The [interactive guide](http://127.0.0.1:3000/guide/) shows how all four combinations of shielded and transparent addresses affect a sample report. The diagram, explanations and quick check use fixed examples, independent of any payment in progress. The public guide can open the selected example in the simulator. From the simulator, use **How it works** or **How to read your report**. Returning preserves the current draft and most recent report. The portable HTML uses `#guide`.

## Address inspector

Open [Address inspector](http://127.0.0.1:3000/inspector/) directly, from the home page or next to **Send to** in the simulator. The portable HTML uses `#inspector`. After the page loads, checking an address and moving between the inspector and simulator work offline.

Select **Try an example** to explore the built-in Unified Address. Entering a public recipient address hides the example. A successful check clears the field and moves to the result. If the check fails, the text stays editable until you clear it or leave the inspector. The inspector starts fresh on each visit.

The comparison shows the payment types available for this address. Change **Sending from** to see how each option affects visibility. Scroll down for the assumptions behind the comparison and the limits of the check. **Simulate** passes only the sender and recipient types to the simulator, which reuses the draft amount or starts with the example amount. Going back without simulating leaves the draft unchanged.

## Migration simulator

Open [Migration simulator](http://127.0.0.1:3000/migration/) or use `#migration` in the portable file. The tool starts with fictional balances. You can also reach it from the simulator, wallet analysis, readiness and developer pages. No balance or other wallet information is passed between tools. Run `pnpm demo:migration` after building for a standalone SDK example.

The amount includes the fee. In the example, 1.00 ZEC leaves Sapling. With four assumed logical actions, 0.00004 ZEC pays the illustrative fee and 0.99996 ZEC enters Ironwood. Its example balance rises from 1.50 to 2.49996 ZEC. The SDK calculates in integer zatoshis and rejects a debit that would leave no positive credit.

This models one mainnet transfer into Ironwood, with no other payments and any change remaining at the source. It assumes valid same-receiver change for old Orchard. See [ZIP 219](https://zips.z.cash/zip-0219) and [ZIP 2006](https://zips.z.cash/zip-2006). In this example the public changes in pool value reveal the transferred amount while the addresses stay shielded. A public observer does not learn the two personal balances from those fields alone.

The example assumes 4, 6 or 8 total logical actions and the [ZIP 317](https://zips.z.cash/zip-0317) conventional rate of 1,000 zatoshis per action under the post-NU8 mainnet rules. The SDK cannot infer a real action count or a wallet's fee from a balance. It does not construct transactions, validate spendability or recommend a migration strategy.

## Wallet analysis

Open [Wallet analysis](http://127.0.0.1:3000/wallet/) or use `#wallet` in the offline edition. **Try an example** fills in fixed fictional data and runs the same local review as the manual questions. Choosing a different answer immediately removes the old report. To start over select **Reset** or **Clear review**. Leaving this tool discards the review and answers. The simulator draft stays separate.

Enter only whether the wallet finished syncing and whether it shows funds in each category. Use **Unsure** when the wallet combines pools or does not show a breakdown. Unknown is never counted as zero. Reviews with unconfirmed sync stop before giving pool-specific guidance. The table compares hypothetical single payments into Ironwood with no change. It cannot say which route an actual wallet would use. The [wallet readiness checklist](http://127.0.0.1:3000/readiness/) separately covers software features.

An experimental v1 file can replace manual input. Open the [synthetic example](packages/core/examples/example.qlens.json) using **Open summary file** or download the same sample from the tool. A real summary is sensitive even without amounts. Never use a backup, exported transaction history or key file. The app cannot authenticate the file, verify its age or determine whether the wallet is synced. There is no live wallet integration. See the [SDK guide](packages/core/README.md) for the format and run `pnpm demo:pools` after building.

## Privacy center

The public page at `/privacy/` explains the data flow, hosting limits and offline download. Opening it from the simulator uses same-document navigation so a draft and the latest result stay in memory. The portable HTML uses the fixed fragment `#privacy`. Back returns to the same payment. Clear session restores the example in that tab only. Reloading starts a fresh session.

To check offline operation, load the page, disconnect and select **Run sample**. This runs the SDK on a fixed example, independent of the current draft. To check for traffic while connected, open the browser’s [Network panel](https://developer.chrome.com/docs/devtools/network/overview), clear it after loading and repeat the sample. Local workers may appear as `blob:` resources. Opening the website, following a link to another page and downloading the HTML are separate network requests.

The page reads the [connect-src directive](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src) in its own security policy without making probe requests. This describes the declared restriction on script connections. It cannot certify the browser, host, extensions, or integrity of a downloaded file. The app attempts to reset on [pagehide](https://developer.mozilla.org/en-US/docs/Web/API/Window/pagehide_event), which browsers may skip. Use **Clear session** before leaving a shared device.

## Advanced checks

Choose **Compare payment options** below the simulator. The comparison works on a separate copy of the input types. Add recipients and change, select funding pools and hold a reference constant. These temporary edits are discarded when the comparison closes. A change to either endpoint restarts it. The offline file includes both `#developers` and `#readiness`.

The inspector accepts one public address in a PNG or JPEG up to 6 MiB and 16,777,216 pixels. It checks declared dimensions before decoding, clears the file selection and never opens a payment link. The browser scales the image on a detached canvas to a longest edge of at most 1,400 pixels. A worker runs jsQR and checks the address. Only the classification returns to the page. Crop large photos to the QR code before choosing the file.

The readiness page includes manual questions, a dated public wallet compatibility snapshot and an editable example for moving between pools. The browser never queries a node. Operators with a local Zebra mainnet RPC endpoint can run `pnpm monitor 8232 --once`, substituting the configured local port. Omit `--once` to observe it every 30 seconds. This optional CLI sends only [getblockchaininfo](https://docs.rs/zebra-rpc/latest/src/zebra_rpc/methods.rs.html) to IPv4 loopback, refuses redirects and displays selected public heights. Node observations can be stale.

## SDK

The [Zingo PC integration](integrations/zingo-pc/README.md) adds QuantumLens Privacy Review to Send and Quick Send. The native wallet checks the exact proposal again after authorization. The private prototype includes a [Windows x64 review build](integrations/zingo-pc/windows/README.md) and [two loopback regtest networks](integrations/zingo-pc/regtest/README.md). See the [technical review draft](integrations/zingo-pc/REVIEW.md) for the trust boundaries and open questions. It has not been submitted to Zingo or released to users.

The [Zingo CLI integration](integrations/zingo/README.md) runs the native Rust SDK on the proposal a local wallet selects for `send`. The trial uses an opt-in build of pinned upstream code and synthetic offline funds. The patch is local to this project. The website continues to use the same Rust engine through WebAssembly with no connection to a wallet.

The [wallet ordering demo](http://127.0.0.1:3000/developers/#wallet-order) uses `createWalletPreview()` to match each recipient to its row even if the wallet lists payments in a different order. Run `pnpm demo:wallet-preview` after building, or see the [wallet integration guide](packages/core/README.md#match-payments-to-wallet-rows). Only synthetic examples are included. Keep payment indices local to a draft. The reviewer receives pool categories in display order and an abort signal. A new edit or account reset cancels pending work. The adapter must stop its worker on abort.

The [developer playground](http://127.0.0.1:3000/developers/#delayed-reply) includes a delayed-reply example. Run `pnpm demo:preview` for the headless version. In an integrating wallet, keep one `createProposalPreview()` per open draft. Call `edit()` before rebuilding, hide the old result immediately and use the fresh callback once. Read the current state again when work completes. On cancellation, account change or close call `clear()` and stop any outstanding workers. Only pool categories belong in this API. Each check describes one transaction and cannot authorize signing.

```ts
import { inspectAddress, inspectPaymentOptions, simulateTransaction } from "@quantumlens/core";

const report = simulateTransaction({
  from: "shielded",
  to: "transparent",
  amount: "1.50",
});
const { sender, recipient, amount, fee } = report.visibility;

const info = inspectAddress(publicAddress);
const inspection = inspectPaymentOptions(publicAddress);
const shielded = inspection?.options.find((option) => option.to === "shielded");
const amountFromTransparent = shielded?.bySource.transparent.amount;
```

The [SDK integration guide](packages/core/README.md) covers the local unpublished alpha. Run `pnpm demo:wallet` after building to compare synthetic proposals in native Rust and TypeScript. The three simple endpoint types are `shielded`, `transparent` and `pqTransparent`. Omit the amount or supply a positive decimal string with up to eight fractional digits. SDK inputs use a decimal point. The UI also accepts a comma.

`inspectAddress` reports outer encoding, network, receiver types and presence of metadata using [zcash_address](https://docs.rs/zcash_address/0.15.1/zcash_address/). Unsupported addresses, including Sprout, and malformed inputs return `null`. Input is limited to 2048 ASCII bytes. Encoding checks do not prove key validity, ownership, wallet support, expiry or balances.

`inspectPaymentOptions` groups receivers by visibility. Check each option’s restrictedSources before using bySource. A shielded example assumes one pool. An Orchard receiver can use Ironwood. The legacy Orchard pool has [separate restrictions](https://zips.z.cash/zip-2006). The SDK offers no address-based simulation for test networks, metadata, unrecognized receivers, unsupported combinations or transparent-source-only [TEX addresses](https://zips.z.cash/zip-0320). Receiver selection depends on the wallet and [ZIP 316](https://zips.z.cash/zip-0316). The simulator cannot determine a wallet’s actual choice.

## Model limits

The basic simulator shows single-recipient examples from a public blockchain observer's perspective. Assume one source type, no extra public outputs, no intermediate hops and the same pool on both shielded sides. The advanced comparison accepts multiple recipients and change and can return unknown for individual amounts. A real wallet can construct a different payment. Public fees and timing can still permit correlation. PQ transparent signatures do not provide confidentiality.

See [Zcash addresses and pools](https://zcash.readthedocs.io/en/latest/rtd_pages/addresses.html), [privacy recommendations](https://zcash.readthedocs.io/en/latest/rtd_pages/privacy_recommendations_best_practices.html) and [ZIP 273](https://zips.z.cash/zip-0273). The app cannot inspect an actual wallet proposal, sign or broadcast. No risk score is calculated.

The browser, clipboard, extensions and host are outside the app's trust boundary. A hosted page request discloses connection metadata. For sensitive scenarios use an independently built local copy offline. Reset clears application state, with no promise of secure memory erasure.

## Checks

```sh
pnpm exec playwright install chromium --only-shell
pnpm verify
pnpm exec playwright install firefox webkit
pnpm test:cross
pnpm test:ux
```

The verification command runs Biome, strict type checking, native Rust tests, Vitest against the built SDK, a production build and Chromium tests. Browser checks use published address vectors and example amounts. They exercise offline operation, public visibility warnings, state reset, keyboard controls, responsive layouts, WebGL and the SVG fallback.

See [security checks for a candidate build](SECURITY.md#candidate-checks) for dependency, delivery and privacy checks. Use synthetic data for every rehearsal.

## Static preview and release checks

`pnpm verify` also starts an isolated loopback preview of the production export, checks it, then closes it. To repeat that step after a build, run `pnpm check:preview`. For a running `pnpm start` instance, run `pnpm check:host` on port 3000 or pass an explicit loopback origin. To check a deployed copy you control, pass its HTTPS origin to `pnpm check:host`. Use the exact local export used for deployment. No credentials, query, URL path or redirects are accepted.

Keep `apps/web/out` for local preview and staging. Serve the reviewed `site/` folder from `pnpm stage:site` with directory indexes. HTTPS checks enforce the same inventory rules before making any requests. The included [Pages header rules](https://developers.cloudflare.com/pages/configuration/headers/) supplement the per-document CSP in the HTML. On other platforms configure equivalent response headers. Disable injected analytics, HTML rewriting, visitor cookies and access logs where possible. Document any residual host logging before inviting testers. A static operator can refresh the public dashboard by publishing the validated summary from `pnpm network:watch` to the host separately. Private tool actions never initiate that collection.

The host check compares the local export against the served bytes, including route data, error pages, scripts, stylesheets, fonts, images, the offline edition and its checksum. It checks privacy headers, MIME types and inline script hashes. Deployment rules in `_headers` are checked through their effects. If the export includes `network/summary.json`, the checker validates the served summary separately against the dashboard schema and size limit. A host without a bundled summary needs a separate feed check. Review freshness, log retention and host trust independently.

Run `pnpm stage:site` after building to rehearse deployment without publishing. It checks the current Next.js export layout and referenced assets, rejects unexpected files and stages a fresh copy under `dist/beta-<id>/site/`. It verifies this folder over loopback and writes a sorted `site.sha256` next to it. Only the contents of `site/` belong on a static host. Keep the inventory with the trusted build and the previous staged directory for rollback. The optional public snapshot is validated and repacked separately from the static hashes. A publisher still needs to update it independently. If a Next.js upgrade changes generated paths, review them before changing the staging rules.

Run `pnpm release:prepare` to build the unsigned offline HTML and SDK archive in `dist/release` with a deterministic inventory named `quantumlens-release.json`. Treat that directory as disposable. Use only the two artifacts named in the current inventory. `pnpm release:check` compares the files with its SHA-256 digests. See [release verification](SECURITY.md#release-verification) for publisher authentication.
