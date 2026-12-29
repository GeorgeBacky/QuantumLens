# Confirm a Zingo PC payment on Windows regtest

For a real Windows Hello prompt in the Electron confirmation flow, use the [separate interactive scenario](../hello/README.md). The native tests below run without user interaction.

This opt-in exercise signs and submits real transactions to two disposable local chains. **Use only the supplied public test vectors.** Neither test accepts an existing profile, arbitrary network, mnemonic or payment request. No public network or real funds are needed.

The Windows x64 process runs the PC wallet's Rust tests. It uses `prepare_reviewed`, Zingolib's `send_stored_proposal(true)` and the sender and recipient wallets. Zebra and lightwalletd run in Ubuntu on WSL2. The SDK only assesses the proposal. This does not exercise clicking through Electron, the native JavaScript binding, Windows Hello, an installed build or a hardware signer. The Electron handlers have a [separate deterministic suite](../overlay/scripts/quantumlens-ipc.test.js).

## Sign the recommended payments

Use **one signing scenario per fresh pair of chains**. The recommendation scenario below and the four-payment regression scenario later in this guide have different final heights. Both require the [test runner](#build-the-test-runner) and the [110-block fixtures](#run-on-a-fresh-pair-of-chains). Stop after starting the fixtures and printing the Linux working directory. For recommendations, use the following command in place of `sign.mjs`.

The runner checks its executable digest and both local chains, then verifies six unsigned reviews and two comparisons. It runs the inactive branch first. The comparison must be unavailable, the old review must be discarded and a fresh recipient scan must show zero payments. Only then can it run the two NU8 cases.

| Branch | Height | Payment | Expected result |
| --- | ---: | --- | --- |
| NU6.3 | 110 | No payment | No recommendation, submission or receipt |
| NU8 | 111 | 0.25 test ZEC | Shielded receipt and 2,000 zat fee |
| NU8 | 112 | 0.05 test ZEC | Separate shielded receipt and 2,000 zat fee |

For each NU8 payment the test asks Zingo to preview a public payment and the full Unified Address of the same disposable recipient. The SDK must recommend the second option. The test tries to reuse the original approval for the edit and requires rejection. It then obtains a new review, checks the complete selected plan, confirms once and rejects reuse. This models an explicit user choice. The SDK cannot authorize a spend.

Run from the QuantumLens checkout in a fresh PowerShell session with Node 22.18 or later. Set `$exe`, `$work` and `$digest` as described below.

```powershell
$env:QUANTUMLENS_REGTEST_SIGN = "1"
$env:QUANTUMLENS_REGTEST_RECOMMEND = "1"
try {
    node integrations/zingo-pc/regtest/recommend.mjs "$exe" "$work" "$digest"
    if ($LASTEXITCODE) { throw "Recommendation test failed. Stop both chains." }
} finally {
    Remove-Item Env:QUANTUMLENS_REGTEST_RECOMMEND -ErrorAction SilentlyContinue
    Remove-Item Env:QUANTUMLENS_REGTEST_SIGN -ErrorAction SilentlyContinue
}
```

On Linux, build the test executable with the same Cargo features and `proving.toml`, omitting the Windows target. Use its verified path and digest in the same command with both environment variables scoped to the Node process.

Zebra must mine exactly one submitted transaction per new block. The sender checks each confirmation and fee. A fresh recipient wallet independently recovers both amounts at the expected heights, checks transaction IDs and empty memos, and finds no transparent payment. The final `recommended-tips` check reads every block on both chains. It checks the two decoded transactions for the expected Ironwood actions, fee and absence of public inputs and outputs. A successful summary contains two receipts on NU8, none on NU6.3, zero peers and empty mempools. Only a zero exit and the complete report count as success.

Always run `python3 -IB regtest.py stop "$work"` from the fixture directory in WSL after the run. Use fresh chains for another run. Never resubmit an uncertain payment.

## What counts as a pass

The runner first checks each chain's genesis, branch, tip, zero peers, loopback listeners and empty mempool. It requires the [six unsigned reviews](results.json) and [two comparisons](comparisons.json) to match the recorded fixtures before starting a signing test. It then runs each network on a fresh wallet funded by the 110 mined rewards. The comparison itself never signs or submits either option.

| Height | Operation | NU6.3 fee in zat | NU8 fee in zat |
| --- | --- | ---: | ---: |
| 111 | Send 0.25 ZEC to the sender's own transparent receiver | 15,000 | 3,000 |
| 112 | Send 0.05 ZEC to a second, shielded test wallet | 10,000 | 2,000 |
| 113 | Combine a shielded and a transparent payment | 15,000 | 3,000 |
| 114 | Shield the transparent output created at 111 | 15,000 | 3,000 |

These are fixture results, not a fee schedule. NU6.3 returns an unavailable assessment. The NU8 mixed case leaves the shielded amount unknown. The fourth operation uses the wallet's existing shield flow.

Each payment consumes one review and rejects a replay. During the fourth operation, the test holds the wallet lock and polls two shield previews and a send quote until **all three are pending**. It releases the lock, checks the previews, creates and cancels a send review and then signs the original shield. The application rejects a competing write. A test must never rely on racing two broadcasts.

The miner includes only the expected transaction as the sole non-coinbase entry. The wallet synchronizes again and checks the transaction ID, branch, height, fee and output structure. A fresh recipient scan must recover the two shielded payments, matching their IDs, heights, values and memo. Finally the runner matches all eight IDs to the mined blocks and requires empty mempools and zero peers. The sender and recipient use separate temporary directories.

## Build the test runner

Use the [pinned wallet setup](../README.md#reproduce-the-offline-trial) to create a fresh checkout. The [manual Windows job](../../../.github/workflows/zingo-pc-windows.yml) emits a standalone `zingo-pc-regtest-msvc-x64` artifact for private evaluation. Use the job's SHA-256 value for `zingo-regtest.exe` after verifying its revision and build provenance. The artifact expires after three days. Keep this fixture executable separate from the desktop package.

Alternatively use the following PowerShell commands in a Windows x64 MSVC development environment with Rust 1.99, CMake and the wallet build prerequisites. Start from the QuantumLens checkout with `$desktop` pointing to the new prepared wallet. Keep the executable in a trusted directory.

```powershell
$kit = (Resolve-Path integrations/zingo-pc/regtest).Path
$env:RUSTUP_TOOLCHAIN = "1.99.0"
$env:CARGO_PROFILE_TEST_DEBUG = "0"
$env:CARGO_PROFILE_TEST_OPT_LEVEL = "0"
$env:CARGO_INCREMENTAL = "0"
Push-Location "$desktop/native"
try {
    cargo fetch --locked --target x86_64-pc-windows-msvc
    if ($LASTEXITCODE) { throw "Dependency fetch failed" }
    cargo test --config "$kit/proving.toml" --frozen --lib --target x86_64-pc-windows-msvc --features zingolib/runtime-sapling-params,quantumlens-fixtures quantumlens -- --test-threads=1
    if ($LASTEXITCODE) { throw "Offline checks failed" }
    $files = @(Get-ChildItem target/x86_64-pc-windows-msvc/debug/deps/zingolib_native-*.exe)
    if ($files.Count -ne 1) { throw "Expected a clean test build" }
    $exe = $files[0].FullName
    $digest = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
} finally {
    Pop-Location
}
```

## Run on a fresh pair of chains

Use the `Ubuntu` WSL distribution with loopback forwarding. Run as the regular user in a separate Ubuntu terminal, from this directory. The [fixture guide](README.md) lists prerequisites and ports. No LAN port forwarding is needed. Leave this shell open while the Windows test runs.

```bash
work="$HOME/ql-regtest-$(date +%s)"
bash prepare.sh "$work" && python3 -IB regtest.py start "$work"
printf '%s\n' "$work"
```

In PowerShell use the printed absolute Linux path as `$work`. Set `$exe` and `$digest` from the trusted build above. Run Node 22.18 or newer on Windows. The environment variable opts into signing for this invocation.

```powershell
$env:QUANTUMLENS_REGTEST_SIGN = "1"
try {
    node integrations/zingo-pc/regtest/sign.mjs "$exe" "$work" "$digest"
    if ($LASTEXITCODE) { throw "Signing test failed. Stop both chains." }
} finally {
    Remove-Item Env:QUANTUMLENS_REGTEST_SIGN -ErrorAction SilentlyContinue
}
```

On Linux, use the matching native test executable, its SHA-256 and the same working directory with `QUANTUMLENS_REGTEST_SIGN=1 node sign.mjs "$exe" "$work" "$digest"` from this directory. A Linux result alone provides no Windows evidence.

**Always stop both fixtures in the Ubuntu terminal, including after failure.**

```bash
python3 -IB regtest.py stop "$work"
ss -nltH | grep -E ':(19032|19033|19067|19068|19132|19133|19167|19168) '
```

Expect no matching listeners. A rerun needs fresh state. Do not retry an uncertain payment. The original `verify` command expects only rewards. The signing runner instead performs its own final check with `signed-tips`.

## Evidence handling

Accept only a zero exit and the complete final JSON. A progress line is insufficient. The report lists the host platform and architecture, executable digest, fixed scenario labels, heights, fees, assessments and chain counts. The runner compares disposable transaction identifiers in memory. It suppresses raw test output and sends only the inclusion request to the local miner through stdin. Avoid capturing the standalone test's stdout or sharing node logs, test binaries, wallet directories or the working directory. Delete disposable fixture data using your normal environment cleanup process.
