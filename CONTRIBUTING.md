# Contributing to QuantumLens

Follow the toolchain setup in the README. Keep changes focused and include synthetic fixtures with independently derived expected results. Keep credentials, local paths, private addresses and raw wallet data out of fixtures, logs and screenshots.

## Rules and interfaces

- For visibility rules, cite the network and applicable upgrade, explain the observer and note the assumptions. Add vectors for unsupported or ambiguous cases. A missing input must never imply stronger privacy.
- Place shared on-chain rules in the native Rust crate. Expose a strict typed API through the SDK. Keep UI copy separate from the decision logic. Follow the [librustzcash coding conventions](https://github.com/zcash/librustzcash/blob/main/CONTRIBUTING.md#styleguides) for related Rust code.
- Document API changes in the package changelog and update both the public examples and the local playground. Keep the offline file self-contained.
- For wallet support changes, include the platform, exact release, review date and primary evidence. Preserve unknowns. A self-report or release note cannot replace an integration test.

## Review

Before committing, review `git diff --cached` locally and run `pnpm check:git` and `gitleaks git --pre-commit --staged --redact`. The Git check covers ignore rules and files already in the index. Gitleaks checks staged changes for recognizable secrets. Review examples manually for private information. The only tracked wallet summary should be the synthetic `packages/core/examples/example.qlens.json`.

Run `node scripts/cargo.mjs fmt --all -- --check`, `pnpm verify`, `pnpm test:cross` and `pnpm demo:wallet`. Include the verified results, affected routes, limitations, and the URL of any specification used for a changed rule. For UI work, check a narrow mobile viewport, keyboard navigation, reduced motion and operation after disconnecting. Use the private channel described in SECURITY.md for sensitive issues.
