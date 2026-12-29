# Contributing to QuantumLens

Start with a small change that someone can reproduce without a wallet. We welcome examples, clearer privacy explanations, accessibility fixes, new test cases and wallet adapters. Write issues, patches and documentation in English.

**Keep personal data out of the repository.** Use public test vectors or invented examples. Never share real addresses, keys, transaction IDs, memos, balances, diagnostic logs, QR codes, wallet files or screenshots of a wallet. Follow [SECURITY.md](SECURITY.md#reporting) for anything that could put people or funds at risk. Please read our [code of conduct](CODE_OF_CONDUCT.md).

## Find a starting point

| I want to work on… | Start here | A useful first contribution |
| --- | --- | --- |
| What the user sees | [Web app](apps/web) and [browser tests](tests) | Improve a label for an unknown amount and check it with keyboard navigation. |
| Wallet integration | [SDK guide](packages/core/README.md) and [examples](packages/core/examples) | Add a synthetic case in which payments are displayed in a different order. |
| The visibility model | [Rust engine](crates/quantum-core/src/proposal.rs) | Add a regression test with input, destination and change pools. Explain which field a public observer can infer. |
| Desktop wallet flow | [Zingo PC trial](integrations/zingo-pc/README.md) | Reproduce an approval, cancellation or sync transition with a local fixture. |

If the change affects the SDK contract or privacy model, describe the expected result in an issue before a large implementation. For a typo or focused fix, a pull request with a short explanation is enough.

## Review a privacy rule

Check the [SDK compatibility policy](docs/SDK_COMPATIBILITY.md) before changing an API or a serialized field. Run `pnpm verify:sdk`. Include the compatibility impact and explain any intentional baseline change. The [audit scope](docs/SDK_AUDIT.md) lists the evidence for an independent SDK review.

Name the network, upgrade, observer and assumptions. Link the primary specification. Derive expected results separately from the implementation and include ambiguous or unsupported cases. Missing information must never make privacy look stronger.

Keep shared rules in Rust and expose them through a strict SDK type. Keep presentation copy separate. Follow the [librustzcash coding conventions](https://github.com/zcash/librustzcash/blob/main/CONTRIBUTING.md#styleguides) for related Rust code. For wallet support claims, identify the platform, exact release, review date and primary evidence. Distinguish published claims from integration tests.

## Work locally

1. Use a fork or a checkout you can write to. Create a branch with `git switch -c improve-review-example`.
2. Follow the [build instructions](README.md#build-and-run-the-examples). Keep both lockfiles intact unless you are changing dependencies. Use `pnpm dev` for the local web app.
3. Add a test or example that shows the behavior. Keep the change focused and run the relevant checks below. Describe any checks you could not run.

| Change | Useful checks from the repository root |
| --- | --- |
| Documentation | Run any changed example. Check relative links, small screens and both GitHub themes. Run `node scripts/readme-cover.mjs` only when updating the cover. |
| Rust or TypeScript SDK | `cargo fmt --all -- --check`, `pnpm verify:sdk`, `pnpm demo:review`, `pnpm demo:recommend`, `pnpm demo:wallet` and `pnpm demo:wallet-preview`. No browser installation is needed for these checks. |
| Browser | `pnpm exec playwright install chromium firefox webkit` once, then `pnpm verify`. Use `pnpm test:cross` and `pnpm test:ux` for interaction changes. |
| Zingo PC | `node --test integrations/zingo-pc/prepare.test.mjs integrations/zingo-pc/regtest/sign.test.mjs` and the [pinned wallet checks](integrations/zingo-pc/README.md#reproduce-the-offline-trial) |
| Dependency updates | Review the new licenses. After building, run `node packages/core/scripts/notices.mjs --check`. Use `--write` to refresh reviewed changes and inspect the resulting diff. |

No signing key, live wallet or public chain is required. The opt-in [signing tests](integrations/zingo-pc/regtest/SIGNING.md) require isolated local infrastructure. Routine checks run without them.

## Send a pull request

- Fork the project and create a branch from the latest `main`. Try a small synthetic example first. The [Rust recommendation demo](crates/quantum-core/examples/recommend.rs) runs with `cargo run --locked -p quantum-core --example recommend`. The [TypeScript demo](packages/core/examples/recommend.mjs) runs with `pnpm demo:recommend` after the [SDK build](README.md#build-and-run-the-examples).
- Explain the user-visible result, the reason and the evidence. Link a relevant issue when available. Describe any compatibility change and update examples or the [SDK changelog](packages/core/CHANGELOG.md) for API changes.
- Preserve unknown values. Keep review data out of analytics, storage, URLs and logs. A proposal preview cannot authorize a spend. Show how you handled edits and late responses when changing wallet flows.
- Run `pnpm check:git`, `pnpm lint` and `git diff --cached --check`. Inspect the staged paths and content. Exclude archives, build output, machine settings and local evidence.
- Run `gitleaks git --pre-commit --staged --redact --ignore-gitleaks-allow` and review examples manually. The only tracked wallet summary is `packages/core/examples/example.qlens.json`.
- For UI changes, check narrow screens, keyboard use, reduced motion and offline behavior. For API changes, update the developer playground and examples. Keep the offline edition self-contained.
- Open the pull request against `main`. Include only work you can share under the [MIT license](LICENSE). Keep applicable [third-party notices](THIRD_PARTY_NOTICES.md) and describe any new sources or generated files. Check upstream contribution rules separately before proposing a change to another project.

External contributions may wait for a maintainer to review the workflow before GitHub runs CI. The `verify` check runs on every pull request. Wallet checks depend on the files changed. The repository owner reviews contributions and approves any future release. See the [maintainer checklist](docs/PUBLIC_RELEASE.md) for reporting channels and release permissions.
