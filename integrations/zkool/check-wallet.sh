#!/usr/bin/env bash
# Run from a fresh, disposable Linux checkout created by wallet.mjs.
set -euo pipefail

test "$(uname -s)" = Linux
test "$(git rev-parse HEAD)" = 56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d
test -f test/quantumlens_native_test.dart
test -f rust/src/pay/reviews.rs
test -f quantum-core/Cargo.toml
export FLUTTER_SUPPRESS_ANALYTICS=true DART_SUPPRESS_ANALYTICS=true
export RUSTUP_TOOLCHAIN=1.99.0
export CARGO_PROFILE_DEV_DEBUG=0 CARGO_PROFILE_TEST_DEBUG=0 CARGO_INCREMENTAL=0
export CARGO_TARGET_DIR="$(realpath -m "${CARGO_TARGET_DIR:-target}")"
flutter_rust_bridge_codegen --version | grep -Fx 'flutter_rust_bridge_codegen 2.12.0'
locks=$(sha256sum Cargo.lock pubspec.lock)

flutter pub get --enforce-lockfile
cargo fetch --locked --target x86_64-unknown-linux-gnu
cargo test --frozen -p rlz --no-default-features --lib quantumlens
flutter_rust_bridge_codegen generate --rust-input crate::api --rust-root rust/ \
  --dart-output lib/src/rust --no-build-runner --no-auto-upgrade-dependency
printf '%s\n' "$locks" | sha256sum --check
cargo build --frozen -p rlz --lib
dart analyze lib/widgets/quantumlens_review.dart lib/widgets/quantumlens_choices.dart \
  lib/pages/tx.dart lib/pages/send.dart \
  lib/router.dart test/quantumlens_review_test.dart test/quantumlens_native_test.dart

flutter test --no-pub -r expanded test/quantumlens_review_test.dart \
  test/send_source_pools_test.dart test/send_openalias_lock_test.dart \
  test/pin_lock_pages_test.dart test/send_asset_edit_test.dart \
  test/send_recipient_delete_test.dart test/send_page_memo_test.dart

# Without a library the opt-in tests would be skipped by an upstream test sweep.
export QUANTUMLENS_NATIVE_LIB="$CARGO_TARGET_DIR/debug/librlz.so"
test -s "$QUANTUMLENS_NATIVE_LIB"
for shielding in false true; do
  echo "Testing local software signing with QUANTUMLENS_SHIELDING=$shielding"
  RUST_LOG=warn NO_PROXY=127.0.0.1 no_proxy=127.0.0.1 \
    flutter test --no-pub -r expanded --dart-define="QUANTUMLENS_SHIELDING=$shielding" \
    test/quantumlens_native_test.dart
done

# Give the bridge one synthetic wallet with both kinds of funds. Use a
# private, disposable directory. Never accept a wallet path from the caller.
echo "Testing shielded inputs and both funding choices through Flutter"
python3 -I - <<'PY'
import os
from pathlib import Path
import subprocess
import tempfile

with tempfile.TemporaryDirectory(prefix="zkool-quantumlens-", dir="/tmp") as work:
    env = dict(os.environ, QUANTUMLENS_FIXTURE=work, RUST_LOG="warn",
               NO_PROXY="127.0.0.1", no_proxy="127.0.0.1")
    subprocess.run(["cargo", "test", "--frozen", "-p", "rlz", "--no-default-features",
                    "--lib", "export_quantumlens_fixture", "--", "--ignored"],
                   env=env, check=True)
    if not all((Path(work) / name).stat().st_size for name in ("fixture.db", "ironwood.hex")):
        raise RuntimeError("Missing synthetic wallet data")
    subprocess.run(["flutter", "test", "--no-pub", "-r", "expanded",
                    "--dart-define=QUANTUMLENS_CHOICES=true", "test/quantumlens_native_test.dart"],
                   env=env, check=True)
PY
printf '%s\n' "$locks" | sha256sum --check
