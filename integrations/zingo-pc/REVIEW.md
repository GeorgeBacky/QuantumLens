# QuantumLens in Zingo PC · draft for ZingoLabs

Would per-payment visibility help people decide whether to confirm a send? This private prototype replaces the privacy badges in the shared **Send** and **Quick Send** confirmation. The form keeps its estimate. Shielding, swaps and migrations remain outside the review.

The [reproduction guide](README.md) targets [Zingo PC 3.1.2 build 212](https://github.com/zingolabs/zingo-pc/tree/fd14d635e531de5ea1aebf51dde06e0f7daa2a5a) with [Zingolib 9.0.0](https://github.com/zingolabs/zingolib/tree/c75d5c0c3073a929ac3b6a2cee57f2e6c78d1aff). Review `desktop.patch` alongside `overlay/`. Use an isolated checkout and test data only.

## What we verified

The [recommendation signing scenario](regtest/SIGNING.md#sign-the-recommended-payments) exercises two fresh reviews for the same recipient. A separate renderer test checks that **Edit payment** leaves the original address unchanged, requires manual entry and authorizes only the new review with its updated fee. The renderer test uses a simulated bridge. The native scenario uses actual wallet signing and mined payments.

The [loopback tests](regtest/README.md) ran against two local Zebra chains at height 110 with separate lightwalletd indexes. The client verified each branch, scanned the blocks and disconnected. Each selected input came from a confirmed mining reward. For each of six proposals, the test validated the quote, re-created the plan, discarded it before signing and rejected reuse. The NU8 mixed batch left the shielded amount unknown. The NU6.3 cases displayed no NU8 estimate. No ordinary transactions entered either chain.

See the [six public results](regtest/results.json) for the exact fields and fees. The [Windows guide](windows/README.md) separates the executable’s offline replay from the full PC client. The replay uses the real confirmation component with recorded results and fictional addresses.

The [paired tests](regtest/comparisons.json) hold the recipient wallet, amount and input constant. At NU8, the shielded proposal hid the recipient and amount without exposing more about the sender or change. NU6.3 returned no recommendation. We also tested a stale review, mismatched receiver, cancellation and attempts to reuse the original approval for the alternative. Choosing a different address requires a new review. The user must verify the whole address independently.

The [separate signing exercise](regtest/SIGNING.md) uses fresh chains. It checks signed payments, block inclusion, a new recipient scan and shielding with overlapping fee requests. The [audit checklist](AUDIT.md) separates evidence from the wallet layer, the Electron handlers and the packaged application. Record the platform and exact revision for each result.

## What crosses each boundary

- **Renderer → wallet.** Electron passes ordered addresses, amounts and optional memos to the wallet for `preview_send` on account zero. After ZNS checks, the review returns the fee, assessment and an opaque ID. Rust holds one comparison record with payments and selected plan in memory, with a five-minute deadline. Erasure is not guaranteed.
- **Wallet → SDK.** The [adapter](../zingo/quantumlens.rs) passes only ordered input, destination and change pool categories to [quantum-core](../../crates/quantum-core/src/proposal.rs). Assessment adds no network calls, telemetry or persistent storage. Reports still reveal payment structure.
- **Confirmation.** Electron binds a single-use authorization to the renderer and review ID for two minutes. Zingo’s settings govern the device prompt. Rust consumes the review and compares the request, fee, assessment and rebuilt plan under the client lock before calling Zingo’s send routine. The renderer handles display and acknowledgment.

## Suggested checks

1. Compare both screens with an Ironwood-funded transparent payment on regtest. Expect a simulation label, public recipient address, amount and fee, and hidden sender address. Verify the total uses the preview fee.
2. Match numbered payments to named recipients by keyboard at high zoom. Can users distinguish a hidden address from an inferable amount? “Hidden” describes on-chain visibility only.
3. Partial or explicitly unavailable assessments require acknowledgment. A split memo must never appear as an extra recipient. Restricted, missing, malformed and expired reviews must block confirmation.
4. Edit a memo, switch wallets or cancel during a simulated prompt. Ignore late approvals. Change an input or target height while preserving the fee. Expect a fresh review and authorization.
5. Simulate a sync timeout and a pending shield. Neither should allow a reviewed send. A lost confirmation reply should direct users to History without claiming the funds stayed put or retrying automatically.

## Limits and questions

The NU8 model covers one step with up to 64 entries per list. Testnet, pre-activation targets and unsupported plans receive no estimate. The offline fixture stops before signing. Real device prompts, localization and installed builds need separate review.

Shield fees use read-only previews. A competing write cannot take the pending proposal through the guarded Electron handlers. Review wallet changes, late approvals, swap recovery, migration and sync restarts across the entire desktop session. The underlying wallet can also be called outside these handlers.

- Should unsupported assessments allow acknowledgment? Should native code enforce that choice?
- Would placing each result beside its recipient reduce ambiguity in named batches?
- Should Zingolib own the comparison record and coordinate it with other pending proposals?

## Sharing the draft

Share only reviewed source with [license notices](LICENSE.zingolabs), reproduction steps and sanitized synthetic results. Exclude wallets, keys, credentials, raw logs, identifiers, private paths, build directories and unsigned binaries. Keep any security findings within the [private reporting process](https://github.com/zingolabs/zingo-pc/blob/fd14d635e531de5ea1aebf51dde06e0f7daa2a5a/SECURITY.md).

OpenAI Codex assisted with implementation, tests, review and documentation. A human contributor should verify the code and edit the draft before submission. This is a proposal for discussion with no upstream endorsement.
