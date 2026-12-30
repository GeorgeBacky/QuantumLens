# QuantumLens SDK registries

These are independent Developer Alpha packages. The SDK has no independent security audit. An alpha review cannot authorize a wallet transaction.

| Registry | Exact install pin | Public imports |
| --- | --- | --- |
| [npm](https://www.npmjs.com/package/@quantumlens/core) | `@quantumlens/core@0.2.0-alpha.8` | `@quantumlens/core` and `@quantumlens/core/upgrades` |
| [crates.io](https://crates.io/crates/quantumlens-core) | `quantumlens-core = "=0.2.0-alpha.3"` | `quantum_core` |

## Verify before installing

The table identifies the intended names and versions. Check each release independently. If you cannot match a registry version to a reviewed release from [GeorgeBacky/QuantumLens](https://github.com/GeorgeBacky/QuantumLens), [build from source](../README.md#build-and-run-the-examples). The crates.io name `quantum-core` belongs to another project. Use that name only for the [workspace path dependency](../crates/quantum-core/README.md#add-the-local-dependency).

1. Check the registry owners, exact version, repository URL and source revision against the maintainer's release record. For workflow releases check the [publication run](https://github.com/GeorgeBacky/QuantumLens/actions/workflows/sdk-publish.yml) for that revision on `main`. On npm also inspect the provenance link and its source workflow. An initial local upload will lack GitHub Actions provenance.
2. Compare the downloaded archive's SHA-256 with the checksum from the trusted release record. A checksum supplied with the same download only detects accidental changes. Inspect `gitHead` in the npm archive's `package.json` or `package.metadata.quantumlens.revision` in the crate's `Cargo.toml`. Those fields identify the declared source. They cannot authenticate the publisher.
3. Keep the exact pin and your consumer lockfile. Run the synthetic examples in [TypeScript](../packages/core/README.md) or [Rust](../crates/quantum-core/README.md) before integrating. Review the [compatibility policy](SDK_COMPATIBILITY.md) before changing versions.

For a crate published by the workflow, set `REVIEWED_SHA` to the independently reviewed 40-character commit. Use the [GitHub CLI](https://cli.github.com/manual/gh_attestation_verify) to verify the attestation against the downloaded archive.

```sh
gh attestation verify quantumlens-core-0.2.0-alpha.3.crate \
  --repo GeorgeBacky/QuantumLens \
  --signer-workflow GeorgeBacky/QuantumLens/.github/workflows/sdk-publish.yml \
  --source-ref refs/heads/main --source-digest "${REVIEWED_SHA:?set REVIEWED_SHA}"
```

## Stage a candidate without publishing

Start with a clean checkout of the reviewed commit. Use the [SDK build toolchain](../README.md#build-and-run-the-examples), npm and `tar`. Install the locked dependencies and run the SDK checks from the repository root.

Use the same Linux x86-64 build environment as the release workflow for independent checksum comparisons. It uses Ubuntu 24.04, Node 24, npm 11.21.3, pnpm 11.25.0, Rust 1.101.0 and wasm-bindgen 0.2.131. A Windows build can produce different WebAssembly bytes, including different path separators in Rust diagnostics. On Windows, use Ubuntu under WSL for the reference build. You can install and test that exact tarball on either host. Stop if the reference build differs from the workflow digest.

```sh
pnpm install --frozen-lockfile
cargo fetch --locked --target wasm32-unknown-unknown
pnpm verify:sdk
pnpm test:registry
```

Run the command for the registry under review. Neither command needs registry credentials. The workspace manifests remain private.

```sh
node scripts/registry.mjs npm 0.2.0-alpha.8
node scripts/registry.mjs crates 0.2.0-alpha.3
```

Each command requires the matching source version and an unused destination. Inspect any previous output before using a new checkout. Both commands check the MIT license, dependency notices and exact archive contents. Package README links point to the source revision. Each directory includes `SHA256SUMS.txt` for its archive.

- `dist/registry/npm/` contains the publishable tarball. Staging strips workspace scripts and development dependencies, sets the public `alpha` tag and checks the packed exports and declarations against the reviewed baseline.
- `dist/registry/crates/` contains the stand-alone Cargo project and its verified archive. The project permits publication only to crates.io. A fresh Rust consumer runs the compatibility and privacy tests against Cargo's unpacked sources. The notice bundle covers the WebAssembly SDK and Zod. Native applications should review their resolved dependency graph separately.

The private tarball in `dist/sdk/`, the local Cargo rehearsal and the [offline HTML inventory](../SECURITY.md#release-verification) have separate purposes. Use only the corresponding registry staging directory for a public upload.

## Maintainer release procedure

Complete the [release checklist](PUBLIC_RELEASE.md), including dependency advisory review. Verify ownership of the npm scope or crate and confirm that the exact version is unused. Review the final files, run the examples against the archives, and record the source SHA, tool versions and archive checksums. Stop if the ownership, source or bytes differ. A timeout can follow a successful upload. Check the registry before retrying.

The repository owner runs the manual [SDK publication workflow](../.github/workflows/sdk-publish.yml) on `main`. Wait for Verify to pass on that commit. Supply the registry (`npm` or `crates`), exact alpha version and 40-character revision. Start with the default `rehearse` mode, which includes registry dry runs and never uploads a package. Check the SHA-256 in the job summary against an independent build. A publication run requires that reviewed digest and the same inputs. Its isolated publishing job receives only the verified archive. The GitHub Actions artifact has a one-day retention setting.

Restrict the GitHub environments to `main` and require maintainer review. Configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) and [crates.io trusted publishing](https://crates.io/docs/trusted-publishing) for `GeorgeBacky/QuantumLens`, workflow `sdk-publish.yml`, with environment `npm` or `crates-io` respectively.

For an initial release where trust cannot yet be configured, use only the explicit `first-publication` mode with the corresponding protected environment secret, `NPM_TOKEN` or `CARGO_REGISTRY_TOKEN`. Use a short-lived credential with the least privilege available. Remove and revoke it after the first upload. Use `trusted-publishing` with OIDC for subsequent releases. If OIDC fails, investigate the trust configuration and stop the run.

### First publication from a local machine

An authorized maintainer can instead perform the initial upload interactively from the same reviewed checkout. Authenticate directly with the intended registry using its CLI. Keep credentials outside Git, build logs and command arguments. Choose **one** of the commands below. Each uploads a public alpha.

**npm** accepts the [reviewed tarball](https://docs.npmjs.com/cli/v11/commands/npm-publish/). Keep the `alpha` tag even on the first release.

```sh
npm publish ./dist/registry/npm/quantumlens-core-0.2.0-alpha.8.tgz --registry=https://registry.npmjs.org/ --access public --tag alpha --ignore-scripts
```

**crates.io** uses [Cargo's publishing command](https://doc.rust-lang.org/cargo/commands/cargo-publish.html), which rebuilds the archive. Rehearse in a fresh target directory. Cargo 1.101 writes its upload candidate under `package/tmp-crate`. Check the actual upload candidate against the staged archive.

```sh
recheck=$(mktemp -d)
cargo publish --dry-run --locked --registry crates-io --manifest-path dist/registry/crates/Cargo.toml --target-dir "$recheck"
cmp dist/registry/crates/quantumlens-core-0.2.0-alpha.3.crate "$recheck/package/tmp-crate/quantumlens-core-0.2.0-alpha.3.crate"
```

Only continue after both commands succeed and the staged files still match the approved checksum.

```sh
cargo publish --locked --registry crates-io --manifest-path dist/registry/crates/Cargo.toml --target-dir target/registry
```

After publication, download the exact version, compare the registry bytes with the staged checksum and repeat the consumer checks before announcing availability. Record the verified package URL, version, revision, checksum and publication method in the public release record. If the check fails, suspend distribution and follow the [security reporting process](../SECURITY.md#reporting).
