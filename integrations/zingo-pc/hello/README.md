# Zingo PC with Windows Hello on NU8 regtest

This private test uses the pinned Zingo PC confirmation screen, the reviewed-send RPC, the Electron spend handlers and the Rust wallet. It runs in a dedicated Electron app. It has no wallet picker, import route, personal profile, arbitrary recipient or public network selector. It does not modify an installed wallet. Keep the executable, native module, reports and temporary data out of the repository and public releases.

## What the test proves

The [native fixture](fixture.rs) has a fixed indexer at `127.0.0.1:19167`. It checks the NU8 regtest branch at height 110, scans locally mined rewards and creates a second disposable wallet using public Zingolib test vectors. The normal desktop regtest schedule stops at NU6.3. Only this fixture enables NU8 at height 1.

1. Zingo previews a transparent payment of 0.25 test ZEC, then compares a full Unified Address from the same test recipient. The SDK must recommend the second option. The fixture discards the original review and requires a new review showing a hidden recipient and amount with a fee of 2,000 zats.
2. The operator controls **Confirm & send**. Zingo's Windows verifier must return success and the Electron handler must grant the matching review. A missing verifier, ordinary dialog, timeout, cancellation or late reply cannot authorize the payment. The app receives a verification result only. Enter credentials only in Windows Security.
3. The real reviewed-send RPC stops and polls sync before native confirmation. Regular background polling stays disabled in the trial. The native wallet reselects the reviewed proposal under the wallet lock and signs once. A local miner checks that the submitted ID is the only pending transaction before including it.
4. Two separate wallets verify the sender's fee and the recipient's note. A fresh scan checks the amount, transaction ID, height and empty memo. Zebra must report one shielded payment at height 111, zero peers and empty mempools. NU6.3 must remain at 110 without payments.

The test selects the fixture's known recipient before opening the confirmation screen. Manual address editing is covered in the separate renderer suite. This exercise cannot establish production readiness, authentication modality, custody of real funds or approval by ZingoLabs.

## Device results

On 29 December 2026 the Windows x64 trial used Electron 45.6.1 and the restricted native module built from `e9144c7`. The payment ran with the `1efc5b5` app. Its first window needed to be shown manually. The follow-up launcher fixed window visibility. A separate cancellation-only build used fresh chains.

| Operator action | Observed result |
| --- | --- |
| Approve the SDK recommendation in Windows Security | Native verification succeeded. Zingo signed and submitted one shielded payment. Zebra included it at NU8 height 111. An independent recipient scan recovered one note for 0.25 test ZEC. The sender paid 2,000 zats. |
| Close a review inside Zingo | The app discarded the review before prompting and allowed a fresh one. |
| Approve during a cancellation-only run | The app discarded both unexpected approvals. Both attempts failed the cancellation check and left both chains unchanged. |
| Request cancellation in Windows Security | The verifier returned false. The app discarded the review, checked both chain snapshots and exited successfully. Both chains stayed at height 110. |

Both completed scenarios ended with zero peers and zero pending transactions. NU6.3 stayed at height 110 in every run. Only the dedicated Electron trial was exercised. The final message distinguishing inconclusive verification was covered by automated tests. No user profile, wallet identifier or device credential is included in these results.

## Build

Start from the [pinned desktop checkout](../README.md#reproduce-the-offline-trial) with its renderer dependencies and the placeholder swap configuration. Keep it outside the repository. Use a Windows x64 host with Windows Hello enrolled, WSL Ubuntu with loopback forwarding, Node 22.18 and the verified Electron 45.6.1 ZIP described in the [Windows build guide](../windows/README.md). Install the QuantumLens workspace dependencies for esbuild.

The [private Windows workflow](../../../.github/workflows/zingo-pc-windows.yml) has a dedicated `hello_only` option. Leave `tests_only` off. Verify the commit, archive digest and SHA-256 of `native.node` against the build log. Use only `zingo-pc-hello-regtest-only`. The add-on excludes import and key export functions. The ordinary desktop module is incompatible.

For local MSVC builds, use a second empty destination and the same Rust toolchain as the Windows workflow.

```powershell
node integrations/zingo-pc/hello/prepare.mjs "$isolated"
if ($LASTEXITCODE) { throw "Preparation failed" }
Push-Location "$isolated/native"
try {
    cargo fetch --locked --target x86_64-pc-windows-msvc
    if ($LASTEXITCODE) { throw "Dependency setup failed" }
    cargo build --config ../hello.toml --frozen --target x86_64-pc-windows-msvc --features zingolib/runtime-sapling-params,quantumlens-fixtures
    if ($LASTEXITCODE) { throw "Build failed" }
    Copy-Item target/x86_64-pc-windows-msvc/debug/zingolib_native.dll "$isolated/native.node"
    Get-FileHash "$isolated/native.node" -Algorithm SHA256
} finally {
    Pop-Location
}
```

In PowerShell, set `$desktop` to the prepared renderer, `$addon` to the verified fixture add-on, `$digest` to its expected SHA-256, `$zip` to the locked Electron archive, and `$out` to a new directory. The output is a private unpacked app.

```powershell
$kit = "integrations/zingo-pc/hello"
node "$kit/build.mjs" "$desktop" "$addon" "$digest" "$zip" "$out"
if ($LASTEXITCODE) { throw "App assembly failed" }
```

## Run

Start [both local fixtures](../regtest/README.md#reproduce) on fresh chains using the default 110 blocks. Use the absolute Linux fixture directory as `$work`. Launch from PowerShell with a fresh report directory for each invocation. Rebuild the app after changing its main process, preload or spend handlers. The launcher rejects older copies that might ignore the selected mode.

```powershell
node "$kit/launch.mjs" "$out" "$digest" "$work" "$out-probe" --preflight
if ($LASTEXITCODE) { throw "Stop the fixtures and inspect the preflight stages" }
$env:QUANTUMLENS_REGTEST_HELLO = "1"
try {
    node "$kit/launch.mjs" "$out" "$digest" "$work" "$out-denial" --denial-only
    if ($LASTEXITCODE) { throw "Inspect the denial report before proceeding" }
    node "$kit/launch.mjs" "$out" "$digest" "$work" "$out-live" --interactive
    if ($LASTEXITCODE) { throw "Inspect the last recorded stage before taking further action" }
} finally {
    Remove-Item Env:QUANTUMLENS_REGTEST_HELLO -ErrorAction SilentlyContinue
}
```

1. The hidden preflight renders a fresh review without opening a device prompt.
2. In the **cancellation test**, look for **Signing is disabled**. Select **Confirm & send** to open Windows Security. Cancel in that system window and wait for **No payment was sent**. Close the app. Cancelling the review inside Zingo only discards the proposal. Select **Review again** to reopen it. An unexpected approval in this mode is discarded and the test fails closed.
3. In the **payment test**, check the amount and network. Select **Confirm & send** and complete Windows Hello locally. Never share a PIN, biometric data, seed, address, transaction ID or raw diagnostic output. A missing or uncertain submission result must never trigger an automatic retry.

Close the app after the recipient check. In WSL, from the regtest script directory, always run `python3 -IB regtest.py stop "$work"`, including on failure. Confirm all eight listeners are closed. Use fresh chains for another payment.

## Read the evidence

The stage report is a local observation, not an attestation from Microsoft. `available` means the availability probe succeeded. `prompt` means the native verifier was invoked. Only `verified` indicates approval. A complete run also needs `signing`, `submitted`, `mined` and `confirmed`, one recovered note and a zero exit status. The preflight, simulated checks and [native-only signing tests](../regtest/SIGNING.md) cannot substitute for this evidence.

The denial-only run requires `prompt`, `native-negative`, `denied` and `no-payment` in order, unchanged chain snapshots and a zero exit status. The pinned Zingo PC verifier exposes a boolean. A false result alone cannot distinguish a user cancellation from a platform failure. Record the action witnessed by the operator separately. A timeout without a native response cannot satisfy this check.
