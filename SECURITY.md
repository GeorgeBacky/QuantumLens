# Security and privacy

The QuantumLens web app and SDK are unaudited local previews for Zcash privacy education. Neither constructs, authorizes, signs or broadcasts transactions. The SDK models an observer reading public blockchain data. A result cannot verify a wallet, identity, receiver key, account balance or protection from every type of analysis.

The [Zingo PC integration](integrations/zingo-pc/AUDIT.md) changes a separate wallet checkout. The full wallet can spend funds and use network services. The [signing test](integrations/zingo-pc/regtest/SIGNING.md) explicitly exercises Zingo's signer on loopback regtest networks with public test vectors. Keep test builds separate from real wallet profiles. Do not enter real credentials or transfer real funds.

## Trust boundaries

- A website host can see request metadata and change what it serves. Use an independently built local copy for sensitive checks. The SHA-256 checksum detects differences from an expected file. It cannot authenticate the publisher by itself.
- The production export embeds a restrictive content security policy. The development server uses network features. Never enter private wallet data during development.
- The browser checks the size, format and declared pixel count of selected QR images locally. Canceling a pending read prevents a new decode. An in-progress browser decode may still finish. The app drops its result and closes the bitmap. A short-lived worker processes the scaled pixels and returns address classifications only. Do not select sensitive files. The browser, extensions, input methods, clipboard, downloaded files and operating system remain outside the app’s control.
- The app holds temporary state in memory and requests a reset on page exit. The browser can skip this event. Clear the session before leaving a shared device. Reset cannot promise secure memory erasure.
- The node monitor runs only as a separate operator command. It accepts a local RPC port and has no access to the page state. No SDK call requires a service.
- The migration simulator uses fictional balances and a hypothetical action count. A single-use worker computes the result locally. No real account data is needed. The fee model cannot verify a wallet's action count, change receiver or actual cost. Opening the simulator from another tool does not copy an address, pool summary or amount into the migration example.
- Wallet analysis accepts presence flags only. The optional v1 summary is plaintext, unauthenticated and sensitive. It can disclose which categories contain funds. Prefer direct SDK calls within a wallet. A file import checks the extension and size before reading, transfers at most 4,096 bytes to a disposable worker and rejects unknown fields, duplicate keys and unsupported versions. The app never writes a file containing the user's answers. The sample download always contains the bundled fictional data. Files, browser download history, OS recent items and backups are outside app control.
- The public dashboard alone uses `connect-src 'self'` in the export. Its same-origin summary request omits credentials and the referrer. The website host can see the visitor's IP, page requests and refresh times. External source links require an explicit click. The offline edition has no dashboard or network updater.
- Live mode makes scheduled requests to a fixed ZecStats.org URL, independent of visits. Upstream requests expose the server's IP and a project user agent. The collector forwards no visitor headers, parameters or request body. It validates and selects public fields only. Treat upstream data as untrusted and potentially delayed. Use the private simulator independently of the dashboard.
- A wallet must recompute its preview on every proposal change and discard stale results on errors. Verify the proposed transaction inside the wallet. Do not use any output as signing authorization.
- For indexed wallet previews, supply disposable payment indices and pool categories only. Rebuild on every display change. The adapter must be trusted, preserve recipient order, and stop its worker on cancellation. The SDK can check the mapping and reply shape but cannot confirm the source wallet's choices or detect every incorrect result from a custom adapter. Keep unsupported plans out of a single-transaction report.

## Candidate checks

Start with a clean checkout and a frozen install. Keep evidence outside the repository. Record the commit, tool versions, test results and outstanding exceptions before approving distribution.

| Area | How to repeat the check | Limit |
| --- | --- | --- |
| Packages | Run `pnpm audit`, `pnpm audit --prod`, `pnpm audit signatures` and [Cargo Audit](https://rustsec.org/) with an updated advisory database. The [pnpm advisory query](https://pnpm.io/cli/audit) uses the package registry. Review package names and registry settings before querying a private dependency graph. | These are point-in-time advisory and registry checks. Review the build scripts, pinned actions and actual distribution contents separately. |
| Repository | Run `pnpm check:git` and `gitleaks git --redact --ignore-gitleaks-allow` on a full history. Inspect staged paths and ignore rules before pushing. | The CI checkout scan covers the checked-out files. It cannot certify history or untracked files. |
| Client | Run `pnpm verify`, `pnpm test:cross` and `pnpm test:ux`. Repeat the browser checks with synthetic inputs on real devices, including Back while scripts are loading, cancellation, offline review and Clear session. | The app disables sensitive inputs during startup and asks browsers to avoid restoring earlier entries. Browser history and recovery behavior vary. Clearing is not a secure wipe. |
| Hosting | Run `pnpm stage:site`, deploy only its reviewed `site/` to an approved host and compare it with `pnpm check:host https://your-approved-origin` from the exact checkout and build. Repeat after any CDN change. | The verifier sees responses to its own requests. Independently review origin and CDN retention, access, DNS, TLS, caching, redirects, error pages and automatic reporting. |
| Public feed | Check a current summary and simulate a delayed or unavailable feed without real wallet data. Confirm private pages still work offline. The dashboard accepts at most 64 KiB of decoded summary data, and the separate server collector caps upstream JSON at 4 MiB. | A schema check cannot prove the accuracy of public data. A static copy needs an independently scheduled publisher. |

The local preview loads the reviewed export before serving page bytes. An unexpected file blocks a fresh preview and makes page refreshes unavailable until the export is clean. The public summary is validated separately so an unavailable feed does not disable private tools. The production checker rejects unreviewed host headers that request browser reports, client hints, speculative loads or automatic navigation. This includes [network error logging](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/NEL) and [reporting endpoints](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Reporting-Endpoints). Keep [frame restrictions](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors) in the HTTP response, alongside the document's own policy.

Keep the previous verified site and its checksums offline. If the hosted bytes or headers diverge, pause distribution, restore the previous verified artifacts and repeat the host check against their original build. For a privacy incident, disable the affected flow, preserve only necessary redacted evidence and use the designated private response channel.

## Reporting

For a security flaw or privacy leak, sign in to GitHub and open [QuantumLens Security](https://github.com/GeorgeBacky/QuantumLens/security). Select **Report a vulnerability** to send a [private report](https://github.com/GeorgeBacky/QuantumLens/security/advisories/new) to the repository maintainer. If the private form is unavailable, withhold details. You can ask for a private contact in an issue without describing the finding or identifying anyone affected.

Include the affected component, commit or SDK version, platform, expected behavior, observed impact and a minimal reproduction with invented data. Never include a seed, key, address, transaction identifier, wallet file, raw log, QR code or real wallet screenshot, even in a private report. Keep findings out of public issues, pull requests and CI output.

The repository owner triages reports against `main`, coordinates fixes privately and decides when to publish an advisory with the reporter. This developer alpha has no supported production release. For conduct complaints use the [conduct reporting channel](CODE_OF_CONDUCT.md#reporting-and-response).

## Release verification

For npm and crates.io use the [registry checks](docs/REGISTRY.md). They cover the public package identity, version, provenance and archive digests. The detached signature procedure below applies to the separate offline distribution.

The local alpha has no published signing identity. Matching checksums detect differences against a trusted reference. A downloaded checksum alone cannot authenticate its own publisher.

For a future approved release, copy the two named artifacts and `quantumlens-release.json` into a fresh staging directory outside the site. Independently rebuild and compare both outputs. A designated signer can sign the exact inventory bytes outside the application, using an Ed25519 release key and a raw detached signature. The following example uses [OpenSSL 3](https://docs.openssl.org/3.5/man1/openssl-pkeyutl/) in that staging directory.

```sh
openssl pkeyutl -sign -rawin -inkey "$OFFLINE_SIGNING_KEY_PATH" -in quantumlens-release.json -out quantumlens-release.json.sig
```

Keep the private key off the web server and outside the repository. Publish the detached signature with the three files. Distribute the trusted public key separately. Verify from a trusted checkout of the matching SDK version with the following command.

```sh
pnpm release:verify /trusted/quantumlens-public.pem /path/to/release
```

The [Node.js verifier](https://nodejs.org/api/crypto.html#cryptoverifyalgorithm-data-key-signature-callback) expects a separately trusted SPKI public key in PEM format. It reconstructs the inventory from the expected filenames and version, compares its bytes and checks the signature. A signature attests only to the two listed artifacts. Review any extra files separately. The source checkout, website and live network data have separate trust boundaries.

Run the complete test suite and the cross-browser checks in the README. Check that the release host preserves CSP hashes and serves directory indexes, does not inject scripts, sets anti-framing headers and does not rewrite the offline download. Compare the downloaded copy against an independently trusted build. Recheck upgrade rules and dependency licenses before publishing. Document any residual findings and repeat checks after fixes.
