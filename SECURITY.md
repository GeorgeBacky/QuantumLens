# Security and privacy

QuantumLens is an unaudited local preview for mainnet privacy education. It does not construct, authorize, sign or broadcast transactions. The SDK models an observer reading public blockchain data. A result cannot verify a wallet, identity, receiver key, account balance or protection from every type of analysis.

## Trust boundaries

- A website host can see request metadata and change what it serves. Use an independently built local copy for sensitive checks. The SHA-256 checksum detects differences from an expected file. It cannot authenticate the publisher by itself.
- The production export embeds a restrictive content security policy. The development server uses network features. Never enter private wallet data during development.
- The browser decodes selected QR images locally. A short-lived worker processes the pixels and returns address classifications only. Do not select sensitive files. The browser, extensions, input methods, clipboard, downloaded files and operating system remain outside the app’s control.
- The app holds temporary state in memory and requests a reset on page exit. The browser can skip this event. Clear the session before leaving a shared device. Reset cannot promise secure memory erasure.
- The node monitor runs only as a separate operator command. It accepts a local RPC port and has no access to the page state. No SDK call requires a service.
- The migration simulator uses fictional balances and a hypothetical action count. A single-use worker computes the result locally. No real account data is needed. The fee model cannot verify a wallet's action count, change receiver or actual cost. Opening the simulator from another tool does not copy an address, pool summary or amount into the migration example.
- Wallet analysis accepts presence flags only. The optional v1 summary is plaintext, unauthenticated and sensitive. It can disclose which categories contain funds. Prefer direct SDK calls within a wallet. A file import checks the extension and size before reading, transfers at most 4,096 bytes to a disposable worker and rejects unknown fields, duplicate keys and unsupported versions. The app never writes a file containing the user's answers. The sample download always contains the bundled fictional data. Files, browser download history, OS recent items and backups are outside app control.
- The public dashboard alone uses `connect-src 'self'` in the export. Its same-origin summary request omits credentials and the referrer. The website host can see the visitor's IP, page requests and refresh times. External source links require an explicit click. The offline edition has no dashboard or network updater.
- Live mode makes scheduled requests to a fixed ZecStats.org URL, independent of visits. Upstream requests expose the server's IP and a project user agent. The collector forwards no visitor headers, parameters or request body. It validates and selects public fields only. Treat upstream data as untrusted and potentially delayed. Use the private simulator independently of the dashboard.
- A wallet must recompute its preview on every proposal change and discard stale results on errors. Verify the proposed transaction inside the wallet. Do not use any output as signing authorization.

## Reporting

Never share a private key, seed phrase, viewing key, address, transaction identifier or real wallet screenshot in an issue. Use synthetic data and include the affected version, platform, expected behavior and minimal reproduction. Report sensitive issues to maintainers privately. This preview has no public reporting endpoint yet. Enable private security reporting and verify the contact channel before distribution.

## Release verification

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
