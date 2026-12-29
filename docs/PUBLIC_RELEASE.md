# Opening the QuantumLens repository

The source can be prepared for collaboration while the repository remains private. Making the source public, publishing an SDK package, distributing a wallet build and deploying a website are separate decisions.

## Before changing visibility

- [ ] Record the candidate commit. Review all branches, tags, Git history, commit authors, old issues, pull requests, workflow logs, caches and artifacts for personal data and publication rights. Remove sensitive material and rotate any exposed credentials before proceeding.
- [ ] Start from a full clone. Run `git rev-parse --is-shallow-repository` and expect `false`. Run `pnpm check:git` and `gitleaks git --log-opts="--all" --redact --ignore-gitleaks-allow`. Inspect the tracked examples and test vectors manually. These checks cover known patterns only.
- [ ] Verify the [original license](../LICENSE), [third-party notices](../THIRD_PARTY_NOTICES.md) and branding. Review each artifact separately. Exclude private evidence, application binaries and fixture working directories.
- [ ] Arrange and test a private security contact and a conduct reporting contact. Update [the reporting instructions](../SECURITY.md#reporting) before inviting outside contributions. Agree who triages reports and who can approve releases.
- [ ] Review GitHub permissions, Actions token access, fork approvals and secret exposure. Keep untrusted pull requests away from credentials and privileged runners. The private-only Windows job needs a separate review before enabling it in a public repository.
- [ ] Review open findings from the [wallet audit scope](../integrations/zingo-pc/AUDIT.md). Clearly label unsupported behavior, untested paths and any remaining risk. Do not imply ZingoLabs adoption or audit completion.

## At opening

- [ ] With the owner's approval, change visibility and confirm that the repository appears as intended to a signed-out visitor. Enable private vulnerability reporting when available and test it before advertising that route.
- [ ] Configure protection for `main`, require the always-running Verify job and set review requirements that the maintainer team can meet. Avoid making a path-filtered workflow a required check for unrelated pull requests.
- [ ] Check the README, issue forms and PR template from a contributor's perspective. Start with a synthetic example or documentation improvement that requires no wallet or secret.

## Before a release

Follow [release verification](../SECURITY.md#release-verification). Confirm the package name and publisher, review dependency advisories, inspect the final archives and reproduce their documented examples in an empty consumer project. An unsigned internal trial is unsuitable for public wallet distribution.
