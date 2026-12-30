# SDK review scope

This is a reproducible scope for independent review of the Open Source Developer Alpha. It records no external audit decision. Record the exact commit, tool versions, operating system, package checksums, exceptions and reproduction steps privately. Use invented data only. Reviewers should never need funds, credentials, wallet files, an RPC endpoint or a signing device for the SDK checks.

## Reproduce the boundary

Start in a clean source checkout and follow the [build guide](../README.md#build-and-run-the-examples). Run `pnpm verify:sdk` and `cargo package --locked -p quantum-core`. Inspect the packed npm and Rust archives separately. For a registry review, also inspect both [registry candidates](REGISTRY.md) and their commit-specific metadata, notices, install instructions and checksums. Compare the license and third-party notices to the reviewed checkout. Follow [the compatibility policy](SDK_COMPATIBILITY.md) for the staging name and baseline review.

| Boundary | Expected evidence |
| --- | --- |
| Native rules and serialization | [Consumer tests](../crates/quantum-core/tests/compatibility.rs) compile against the local archive. Assessments retain every recipient. Malformed proposals fail and incomplete proposals remain uncertain. |
| WebAssembly and ESM | Both packed entry points resolve. The [TypeScript baseline](../tests/compatibility/typescript) and strict [consumer](../tests/consumer.mts) agree. Rebuild independently and compare packed files, bindings, notices and dependency versions. |
| Ranking and notices | Trace the [shared cases](../tests/compatibility/privacy.json) to protocol assumptions. Check the 64-row and eight-plan boundaries, original candidate positions, public change counts and precedence of partial and restricted outcomes. Validate the expected values independently of the code. |
| Wallet isolation | Confirm temporary indices are used only for mapping. Review cancellation, reordering and stale results in the [wallet example](../packages/core/examples/wallet-preview.mjs). Check worker termination and host logging separately. |
| Distribution | Check package names, publisher control, registry permissions, dependency advisories, build environment, packaged contents and provenance. Retain private evidence separately from source. |

The SDK cannot prove the wallet selected the right inputs, mapped the recipient correctly, preserved intent, used a trustworthy worker or signed the exact displayed payment. Review those responsibilities in the wallet itself. See [Zingo PC audit scope](../integrations/zingo-pc/AUDIT.md) and [Zkool trial limitations](../integrations/zkool/README.md). Production releases, approvals and real-fund testing require separate decisions.

Report findings through the [private security channel](../SECURITY.md#reporting). Include the affected commit and component, impact, expected behavior, synthetic reproduction and retest result. Track fixes, reviewer acceptance and unresolved risks before describing a release as independently reviewed.
