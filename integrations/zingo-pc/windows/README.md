# Windows x64 review client

This unsigned portable package is for internal evaluation. It uses the pinned Zingo PC renderer, the real Rust module built for `x86_64-pc-windows-msvc` and Electron 45.6.1. No installation, signing identity, swap key or publication step is required.

## Try it

Extract the entire ZIP into a new directory. Keep all files together. Open **Zingo PC Review.exe**.

1. The first window replays the [six regtest results](../regtest/results.json) with the actual confirmation component, a simulated bridge and fictional addresses. It has no Electron preload, blocks network requests and always refuses authorization. **Cancel** returns to the example list.
2. Select **Review → Open Zingo PC test build** to relaunch the full desktop client after a warning. The `--desktop` flag selects that client directly. Zingo's network behavior applies there. Use only disposable test wallets. Never enter a real seed or use real funds.
3. Close the client and open the executable again to return to the offline review.

The package uses a separate app ID, credential service and storage root at `%LOCALAPPDATA%\QuantumLens\ZingoPCReview`. The packaging script disables runtime registration of the `zcash:` URI handler, sets the native wallet base directory to the review profile and uses a distinct window title. These changes apply to the private Windows package only. The original source patch remains independent of the packaging wrapper.

In the **NU8 transparent payment** example, choose **Compare a Unified Address**, enter only the fictional token `u1demo` and select **Compare**. The replay shows the [recorded comparison](../regtest/comparisons.json). Select **Keep original** to dismiss it. **Edit payment** leaves the replay for the example list. Never enter personal data here.

For live unsigned proposals use the [loopback tests](../regtest/README.md). For confirmation against disposable local chains use the [separate native signing runner](../regtest/SIGNING.md). The Windows replay consumes recorded reports. It does not start a node, sync funds or sign transactions. The full client retains wallet functions. Use test wallets only.

## Rebuild in a disposable Windows workspace

Use Node 22.18, Yarn Classic 1.22.22 and a fresh [prepared desktop checkout](../README.md). Install the QuantumLens workspace dependencies so the replay can use the existing esbuild package in `apps/web`. For a standalone source review kit, install `esbuild@0.28.2` at the kit root with `npm install --ignore-scripts --no-save --no-audit esbuild@0.28.2`.

The [private manual workflow](../../../.github/workflows/zingo-pc-windows.yml) builds the x64 module using Rust 1.99 on Windows with MSVC. The desktop artifact contains `native.node` and the matching Visual C++ runtime DLLs. A separate test artifact contains the regtest executable. Both expire after three days. Selecting `tests_only` skips the desktop module. Verify the run's source revision, artifact digest and file hashes before using those binaries. Alternately, use the workflow's build commands in a local MSVC environment. Never supply a signing certificate or a real swap key.

In PowerShell, from the QuantumLens root, set `$desktop` to the prepared checkout and `$modules` to the verified folder containing the three native files. Use a new output directory.

```powershell
$trial = Join-Path $env:TEMP ("ql-review-" + [guid]::NewGuid().ToString("N"))
$downloads = Join-Path $trial "downloads"
$out = Join-Path $trial "output"
New-Item -ItemType Directory -Path $downloads | Out-Null
yarn --cwd "$desktop" install --ignore-scripts --frozen-lockfile --non-interactive
if ($LASTEXITCODE) { throw "Dependency setup failed" }
$electron = "electron-v45.6.1-win32-x64.zip"
Invoke-WebRequest -Uri "https://github.com/electron/electron/releases/download/v45.6.1/$electron" -OutFile (Join-Path $downloads $electron)
Invoke-WebRequest -Uri "https://github.com/atom/node-keytar/releases/download/v7.9.0/keytar-v7.9.0-napi-v3-win32-x64.tar.gz" -OutFile (Join-Path $downloads "keytar.tar.gz")
node integrations/zingo-pc/windows/package.mjs "$desktop" "$modules" "$downloads" "$out"
if ($LASTEXITCODE) { throw "Packaging failed" }
& ./integrations/zingo-pc/windows/check.ps1 -Directory (Join-Path $out "package/win-unpacked")
```

The packager verifies the Electron ZIP against the locked Electron package and pins the keytar archive hash observed during the trial. It writes generated files only in the disposable checkout and output folder, restores the temporary packaging manifest and checks the executable architecture and unpacked module. The self-check starts both modes in fresh profiles, verifies native loading with a closed wallet, checks for a rendered page and exits. It retains no screenshot. Test startup separately from a full device authentication and spending test.

To regenerate just the offline replay without Windows binaries, use `node integrations/zingo-pc/windows/replay.mjs <prepared-desktop> <new-html-file>` after installing the renderer dependencies.

## Distribution limits

No MSI, code signature, installation test, mainnet transaction, real OS authentication or broadcast is part of the trial. The MSVC library is a debug build with runtime Sapling parameters. A local checksum identifies a file but does not authenticate the publisher. Keep binaries and private CI logs outside the source review package.
