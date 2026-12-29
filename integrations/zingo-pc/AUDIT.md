# External security review scope for QuantumLens in Zingo PC

**Private draft for independent review.** Can a user of Send or Quick Send tell which payment they are authorizing, and can the wallet sign only the plan they reviewed? Check that adding the review preserves existing wallet operations and keeps payment data local to the intended components.

## Review target

Record the exact QuantumLens commit and any local changes before starting. Use [the preparation guide](README.md) to create a fresh checkout of Zingo PC 3.1.2 build 212 (`fd14d635e531de5ea1aebf51dde06e0f7daa2a5a`). Verify that the native lockfile resolves Zingolib 9.0.0 at `c75d5c0c3073a929ac3b6a2cee57f2e6c78d1aff`.

Review [desktop.patch](desktop.patch) together with the additions copied by [prepare.mjs](prepare.mjs). A diff of tracked files alone misses the copied sources. Include the Windows packaging changes and the test harnesses used for evidence.

| Boundary | What to trace |
| --- | --- |
| Send and Quick Send → Electron | Follow the shared confirmation modal, [review hook](overlay/src/components/send/useQuantumLens.ts), RPC, preload and main process. Zingo handles ordered addresses, amounts and memos. The preview reply should contain only the fee, assessment and opaque review ID. |
| Native wallet → SDK | Follow [the native comparison record](overlay/native/src/quantumlens_pc.rs), [adapter](../zingo/quantumlens.rs) and [assessment](../../crates/quantum-core/src/proposal.rs). Only ordered input, recipient and change pool categories should enter the SDK. Even the report can reveal payment structure. |
| Optional alternative → original review | Trace [address checks and reselection](overlay/native/src/quantumlens_compare.rs) through the [recommendation](../../crates/quantum-core/src/recommendation.rs) and [comparison UI](overlay/src/components/send/components/QuantumLensCompare.tsx). Check ownership warnings, network and receiver matching, stale replies, edits, concurrent authorization, failed previews and expiry. Neither an address match nor a recommendation should confer authority to replace or spend the original plan. |
| Review → spend | The renderer controls acknowledgment. Electron controls authorization under the wallet's device prompt setting. Rust owns the selected plan and compares it under the exclusive client lock before Zingo signs. A review ID alone grants no spending authority. |

Assume trusted wallet processes, renderer and host. The estimate concerns public blockchain visibility. It makes no anonymity guarantee against counterparties or network observers. Exclude cryptographic and consensus research, upstream code unrelated to the integration, offensive testing, public networks, real funds, existing user profiles and distribution signing. Review legacy operations only where they share state with this flow.

## Evidence to reproduce

Start with [the prior trial](REVIEW.md). The [six recorded cases](regtest/results.json) cover transparent, shielded and mixed proposals on two [loopback chains](regtest/README.md). Those Linux tests stop before signing. The [Windows replay and startup checks](windows/README.md) exercise presentation and loading. Mock prompts provide no evidence of OS authentication.

Treat every item below as an independent verification target. Use synthetic data, disposable profiles and isolated regtest rewards. Keep all node and indexer endpoints on loopback. Stop if network identity, isolation or the selected profile is uncertain.

## Acceptance checklist

- [ ] **Rebuild the Windows package** and check pinned inputs, locked dependencies and packaged files. Verify profile and credential separation from installed Zingo. Confirm that replay cannot authorize or contact a service and that users can distinguish full desktop mode.
- [ ] **Reconcile the display with the proposal** on both screens. Check recipient order after name checks, amounts, proposal fee and total. Verify the NU8 simulation label, unknown shielded amount in the mixed case and unavailable estimate before NU8. Check the one-step and 64-entry per-list limits. Split memos must never appear as extra recipients.
- [ ] **Block payment for missing, malformed, expired or restricted reviews.** Valid partial or unavailable assessments require explicit acknowledgment for that review. Check that edits, cancellation, wallet replacement and late prompt replies cannot carry an old decision forward.
- [ ] **Bind each authorization to one renderer and one review ID.** Check single use, the two-minute grant lifetime, the 290-second UI timeout and five-minute native expiry. Exercise approval and denial with a real device prompt separately from the disabled setting. No reviewed call may fall back to a legacy confirmation.
- [ ] **Compare the rebuilt plan under the wallet lock.** Check chain, ordered payments and memos, fee, assessment, selected inputs, pools, change, anchors, target height, transaction version, confirmation policy and fee parameters. Even with the same fee, a changed plan must require a new review and authorization. A rejected plan must never remain available for a later send.
- [ ] **Interleave two shield operations** with quotes, previews, cancellation and reviewed confirmation. Cover both completion orders, pending shields, swap recovery and sync restart. Record the operation order and proposal owner. Require serialization or explicit refusal wherever operations conflict. No operation may clear, replace, authorize or spend another's proposal.
- [ ] **Distinguish failures before and after the confirmation call.** An unconfirmed sync stop must prevent native confirmation. After a lost confirmation reply, show unknown status and direct the user to History. Check for duplicate sends and automatic retries.
- [ ] **Verify Windows regtest signing** in a separate disposable run using the [opt-in procedure](regtest/SIGNING.md). Record which layers actually ran. Compare the approved payment and fee with the signed result locally. Distinguish transaction signing, submission and mined confirmation. Require zero signatures for rejected reviews. Record any unexercised desktop or device step as unverified.
- [ ] **Check real device approval separately** using the [Windows Hello Electron scenario](hello/README.md). Confirm cancellation leaves both chains unchanged. Require a fresh review, positive native verification and independent receipt before recording success. Keep local evidence private.
- [ ] **Trace sensitive data** on normal and error paths. Check for added network calls, telemetry, persistence and diagnostic output. Check that abandoned reviews expire and stale cancellation leaves a newer review intact. Dropping the in-memory record provides no secure erasure guarantee.

## Private handoff and closure

Agree on a private reporting channel with maintainers before exchanging findings. Follow [the reporting policy](../../SECURITY.md#reporting). Share only reviewed source, [license notices](LICENSE.zingolabs), reproduction steps and sanitized results. Omit wallets, keys, credentials, addresses, memos, note references, review and transaction IDs, private paths, raw logs, screenshots and binaries.

For each check, record **pass**, **fail** or **unverified**, the revision, OS and tool versions, build flags, fixture, command or steps, expected and observed behavior, and whether each component was real or simulated. For failures, include impact, severity rationale, source location, suggested correction and owner. Keep sensitive details out of public issues.

Return a private report listing coverage gaps and remaining risks. Retest corrections on the identified revision and link each result to its finding. Leave unresolved or untested items open for an explicit maintainer decision. Completing this checklist confers no release approval or upstream endorsement.
