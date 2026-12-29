# Maintaining the Open Source Developer Alpha

The alpha covers source, examples and tests. Publishing an SDK package, distributing a wallet build and deploying a website each need a separate decision. The repository owner handles security triage and release approval. Keep evidence, internal links and account data outside Git.

## Review the source candidate

- [ ] Record the candidate commit. Review all branches, tags, Git history, commit authors, old issues, pull requests, workflow logs, caches and artifacts for personal data and publication rights. Remove sensitive material and rotate any exposed credentials before proceeding.
- [ ] Start from a full clone. Run `git rev-parse --is-shallow-repository` and expect `false`. Run `pnpm check:git` and `gitleaks git --log-opts="--all" --redact --ignore-gitleaks-allow`. Inspect the tracked examples and test vectors manually. These checks cover known patterns only.
- [ ] Verify the [original license](../LICENSE), [third-party notices](../THIRD_PARTY_NOTICES.md) and branding. Review each artifact separately. Exclude private evidence, application binaries and fixture working directories.
- [ ] Check the private reporting instructions for [security](../SECURITY.md#reporting) and [conduct](../CODE_OF_CONDUCT.md#reporting-and-response). Never send real reports as a test.
- [ ] Review GitHub permissions, Actions token access, fork approvals and secret exposure. Keep untrusted pull requests away from credentials and privileged runners. The private-only Windows job needs a separate review before enabling it in a public repository.
- [ ] Review open findings from the [wallet audit scope](../integrations/zingo-pc/AUDIT.md). Clearly label unsupported behavior, untested paths and any remaining risk. Do not imply ZingoLabs adoption or audit completion.

## Check GitHub access

- [ ] With the owner's approval, change visibility and confirm that the repository appears as intended to a signed-out visitor. Enable private vulnerability reporting when available and test it before advertising that route.
- [ ] Require pull requests and the always-running `verify` check from GitHub Actions on `main`. Block force pushes and deletion. Keep path-filtered checks optional for unrelated pull requests. A sole maintainer cannot approve their own changes. Require an independent approval when there is a second trusted maintainer.
- [ ] Require maintainer approval for workflows from external contributors. Review the entire diff, including build scripts and dependencies, before approving a run. Keep the token read-only and the Windows artifact workflow disabled.
- [ ] Check the README, issue forms and PR template from a contributor's perspective. Start with a synthetic example or documentation improvement that requires no wallet or secret.

The following read-only checks cover the remote settings and outstanding artifacts. Run them with an authenticated GitHub CLI from an administrator account. Check each response against the policy above.

```sh
gh api repos/GeorgeBacky/QuantumLens/branches/main/protection
gh api repos/GeorgeBacky/QuantumLens/private-vulnerability-reporting
gh api repos/GeorgeBacky/QuantumLens/actions/permissions/workflow
gh api repos/GeorgeBacky/QuantumLens/actions/permissions/fork-pr-contributor-approval
gh api repos/GeorgeBacky/QuantumLens/actions/workflows/zingo-pc-windows.yml --jq .state
gh api repos/GeorgeBacky/QuantumLens/actions/artifacts --jq .total_count
```

## Before a package or binary release

Follow [release verification](../SECURITY.md#release-verification). Confirm the package name and publisher, review dependency advisories, inspect the final archives and reproduce their documented examples in an empty consumer project. An unsigned internal trial is unsuitable for public wallet distribution.
