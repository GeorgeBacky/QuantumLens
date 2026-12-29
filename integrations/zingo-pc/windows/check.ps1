param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $Directory).Path
$exe = Join-Path $root 'Zingo PC Review.exe'
$expected = @(
    'resources/app.asar',
    'resources/app.asar.unpacked/build/native.node',
    'resources/app.asar.unpacked/node_modules/keytar/build/Release/keytar.node',
    'vcruntime140.dll'
)
foreach ($file in $expected) {
    if (-not (Test-Path -LiteralPath (Join-Path $root $file) -PathType Leaf)) {
        throw "Missing application file $file"
    }
}
foreach ($mode in @('replay', 'desktop')) {
    $flags = @('--self-check')
    if ($mode -eq 'desktop') { $flags += '--desktop' }
    $process = Start-Process -FilePath $exe -WorkingDirectory $root -WindowStyle Hidden -ArgumentList $flags -PassThru
    if (-not $process.WaitForExit(60000)) { throw "Timeout in $mode mode" }
    if ($process.ExitCode -ne 0) { throw "$mode check failed with exit code $($process.ExitCode)" }
    Write-Output "Windows x64 $mode check passed."
}
