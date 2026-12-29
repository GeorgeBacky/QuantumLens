#!/usr/bin/env bash
# Build the two local regtest fixtures on x86_64 Linux as an unprivileged user.
set -euo pipefail
umask 077
export PATH=/usr/bin:/bin
[[ $EUID -ne 0 && $(uname -sm) == 'Linux x86_64' ]] || exit 1
[[ $# == 1 ]] || { echo "Usage: bash prepare.sh /path/to/new-directory" >&2; exit 1; }
code=$(cd -- "$(dirname -- "$0")" && pwd -P)
mkdir -m 700 -- "$1"
cd -- "$1"
export HOME="$PWD/home" TMPDIR="$PWD/tmp"
mkdir -p "$HOME" "$TMPDIR"
fetch() {
    curl --fail --silent --show-error --retry 3 --location --proto '=https' --proto-redir '=https' --output "$2" "$1/$2"
    echo "$3  $2" | sha256sum --check
    tar xzf "$2"
}
fetch https://go.dev/dl go1.27.5.linux-amd64.tar.gz \
    174b28eaedab04ef98bf14ee72d24122d14f66fcde618c76028b61d9f88fff91
fetch https://github.com/ZcashFoundation/zebra/releases/download/v8.0.1 zebrad-8.0.1-x86_64-unknown-linux-gnu.tar.gz \
    bcca8c8d6b88b9e7dbba4244f14a5104cdbe906bd09f7c714045f94b4c551e4a
echo '4251d0cf40e52bc964618c0df3921a6b8c76480f7a404b3963a3ef4afa6a8752  zebrad' | sha256sum --check

# Keep all build state under the fresh work directory, including Go's module cache.
export PATH="$PWD/go/bin:$PATH"
build() {
    env -i PATH="$PATH" HOME="$HOME" TMPDIR="$TMPDIR" GOTOOLCHAIN=local \
        GOENV=off GOTELEMETRY=off CGO_ENABLED=0 GOSUMDB=sum.golang.org go "$@"
}
mod=github.com/zcash/lightwalletd@v0.7.0
build install -p 6 "$mod"
build version -m home/go/bin/lightwalletd | grep -F $'mod\tgithub.com/zcash/lightwalletd\tv0.7.0\th1:IMrvDHHMaVduE4lI7tFA1qcwZ/yiMXo4cUTPZdD4Izg='
probe="$PWD/probe"
(cd "$HOME/go/pkg/mod/$mod" && build build -p 4 -mod=readonly -o "$probe" "$code/probe.go")
sha256sum zebrad home/go/bin/lightwalletd probe > regtest.sha256
