# SDK compatibility policy

QuantumLens is a source-only Developer Alpha. Pin a reviewed Git revision and keep its lockfiles. Build the Rust engine and TypeScript package from the same checkout. Matching version strings alone do not identify a build. No npm or crates.io package is an official distribution yet. The [registry procedure](REGISTRY.md) covers separately staged release candidates.

## What wallet developers can rely on

The baseline is the public alpha at [210ca78](https://github.com/GeorgeBacky/QuantumLens/commit/210ca78dd4cad2ea2c69896c9a95b47feeab020a). The current source versions are `@quantumlens/core 0.2.0-alpha.8` and `quantum-core 0.2.0-alpha.3`. Their version numbers advance independently.

| Surface | Compatibility commitment for the 0.2 line |
| --- | --- |
| [TypeScript](../packages/core/README.md) | Keep both ESM entry points, `@quantumlens/core` and `@quantumlens/core/upgrades`. Preserve existing calls, named exports, required and optional properties, readonly inputs, discriminated unions and return types. |
| [Rust](../crates/quantum-core/README.md) | Preserve the `quantum_core` import path, public modules, function signatures, field names and types, enum variants, documented trait bounds and typed failure cases. Keep existing exhaustive matches valid. |
| Wallet records | Preserve serialized field names, discriminators, notice scopes and codes, zero-based indices, nullable recommendations and documented bounds. Match recipients to display order before reviewing. |
| Comparison | Keep original candidate indices across exclusions. An incomplete comparison must not pick a plan. A tie, tradeoff or insufficient coverage has no winner. Compare only alternatives for the same payment. |
| Async drafts | An edit invalidates the last result immediately. A cleared, superseded or failed draft must not restore an earlier result. A review is never authorization. |
| Privacy | Proposal reviews and recommendations run locally with pool categories. Indexed adapters use temporary positions. They require no address, amount, memo, key, storage, telemetry or network access. |

Pin a current runtime with the platform types for `AbortSignal` and `URL`. CI checks strict TypeScript using NodeNext and Bundler resolution, including Node and Web Worker declarations. Use an ESM-capable build with WebAssembly support. CommonJS, direct imports below `dist/`, generated WebAssembly symbols and a stable native binary ABI are outside this contract.

## What can change

- Translate by notice code and scope. English wording, error text and internal implementation details can change.
- Protocol references, supported upgrades and assessments can change when rules or evidence change. Recompute the review for each draft. Never persist a previous verdict as authorization. Security fixes may tighten validation. Document changed outcomes and update the affected fixtures in the same pull request.
- A backwards-compatible addition still needs review. Adding a variant to an exhaustive Rust enum or widening a closed TypeScript result union can break a wallet even if its old names remain. Treat those changes as breaking.
- For a breaking change before 1.0, move the affected package to a new minor line, document the old and new calls and supply a migration example. After 1.0, use a major release. Deprecate old entry points in a compatible release first where safe. Never replace published bytes under an existing version. These are project commitments in addition to the [SemVer prerelease rules](https://semver.org/spec/v2.0.0.html) and [Cargo compatibility guidance](https://doc.rust-lang.org/cargo/reference/semver.html).

## Check a candidate

Follow the [source build instructions](../README.md#build-and-run-the-examples). Use Node.js 22.18 or newer, `tar`, the locked pnpm toolchain, Rust and the pinned wasm-bindgen CLI. From the repository root run `pnpm verify:sdk`. The command runs without a browser or wallet. Initial dependency installation may require network access.

1. Compile and test the workspace. The [external Rust tests](../crates/quantum-core/tests/compatibility.rs) use public paths, typed function pointers, destructuring, exhaustive matches and serialization.
2. Check dependency notices and create the npm archive. Compare actual ESM exports and normalized TypeScript declarations with the [reviewed baseline](../tests/compatibility/typescript). Compiler, dependency pin or dated constant updates may require review even when the change is compatible.
3. Build a local Cargo archive under the proposed name `quantumlens-core` and test an isolated consumer against the unpacked sources. The existing path dependency remains `quantum-core`. Both manifests block publishing. The rehearsal makes no claim to a registry name.
4. Check the [shared privacy vectors](../tests/compatibility/privacy.json) in native Rust and TypeScript/Wasm. Cases specify exact assessments, notice codes and scopes, indices, shortlist and pairwise advantages. Review fixture changes against the intended model before accepting them. English strings are excluded.
5. Run `pnpm benchmark:sdk` to repeat the 392 synthetic single-payment cases and the maximum-size comparison. It prints counts and warm p50/p95 times in milliseconds. CI enforces privacy outcomes and limits. Compare timings on the same host and runtime. They are measurements, not latency guarantees.

The [Verify workflow](../.github/workflows/verify.yml) also installs the archive in an empty consumer and runs [strict typing checks](../tests/consumer.mts). It bundles the installed package into a [Web Worker](../packages/core/scripts/check-workers.mjs) and replays the shared cases offline in Chromium, Firefox and WebKit. With Playwright browsers installed, repeat this step from the repository root using `node packages/core/scripts/check-workers.mjs /path/to/consumer`. Use a consumer with the freshly built archive installed through npm. These tests cover the supported examples and contractual surfaces. They cannot prove compatibility with arbitrary wallet code.

## Review a deliberate change

Inspect the first reported difference. For an unintended change, restore the contract. For an intentional change, classify the impact, update the [changelog](../packages/core/CHANGELOG.md), adjust downstream examples and add a regression case. Rebuild and pack before running `node scripts/sdk-api.mjs --update` locally. Review all changed declaration and metadata files. Rerun `pnpm verify:sdk`. CI rejects the update command.

Before publishing, verify publisher authority, names, versions, package contents, dependency advisories and provenance. Rehearsal output stays local. See the [audit scope](SDK_AUDIT.md) and [release checklist](PUBLIC_RELEASE.md).
