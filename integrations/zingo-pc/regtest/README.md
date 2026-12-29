# Local Zingo regtest networks

This page covers mining rewards and reviewing unsigned proposals. For the separate **opt-in signing and shielding tests** on fresh chains, follow [the signing guide](SIGNING.md). Its miner checks an exact pending transaction before including it.

The fixtures run two pairs of Zebra and lightwalletd processes on x86-64 Linux. Each network activates all upgrades through its indicated version at height 1. Both use the public regtest receiver `REG_O_ADDR_FROM_ABANDONART` in [Zingolib’s pinned test vectors](https://github.com/zingolabs/zingolib/blob/c75d5c0c3073a929ac3b6a2cee57f2e6c78d1aff/crates/zingolib/src/testutils/test_vectors.rs#L26). Mining creates a single Ironwood action per block. The receiver is public test data. These scripts have no need for a wallet, a mnemonic or a private key.

| Active through | Branch ID | Wallet gRPC endpoint | Zebra RPC / P2P | Metrics |
| --- | --- | --- | --- | --- |
| NU6.3 | `37a5165b` | `http://127.0.0.1:19067` | 19032 / 19033 | 19068 |
| NU8 | `42e13092` | `http://127.0.0.1:19167` | 19132 / 19133 | 19168 |

Use the pinned client’s default regtest schedule for NU6.3. The second fixture requires a client configured for NU8 from height 1. The endpoints use plaintext gRPC. Zebra’s local RPC has cookie authentication disabled. Run only on an isolated development machine, keep all ports on loopback and stop the fixtures after the tests.

## Reproduce

Run from the directory containing these scripts as a regular user. The tested host was WSL2 Ubuntu with Python 3.14.4. Use a private path on the Linux filesystem. Required tools include Bash, Python 3.10+ with Linux pidfd support, curl, tar, sha256sum and ss. Use LF line endings for the Bash script.

```bash
work="$HOME/ql-regtest-$(date +%s)"
bash prepare.sh "$work"
python3 -IB regtest.py start "$work"
python3 -IB regtest.py verify "$work" > "$work/verified.json"
# Run wallet scenarios against the explicit loopback endpoints above.
python3 -IB regtest.py verify "$work" > "$work/after.json"
python3 -IB regtest.py stop "$work"
```

Preparation creates a fresh mode-0700 directory and downloads [Go 1.27.5](https://go.dev/dl/), [Zebra 8.0.1](https://github.com/ZcashFoundation/zebra/releases/tag/v8.0.1) and [lightwalletd v0.7.0](https://github.com/zcash/lightwalletd/releases/tag/v0.7.0) plus Go module dependencies. The script checks pinned SHA-256 values for both archives and the Zebra executable, enables Go’s checksum database, checks the lightwalletd module version and checksum, then records binary hashes for subsequent checks. A local Go build can embed different working paths. The indexer’s default development version banner comes from the source build. The module metadata and protocol version identify the release.

Start mines 110 blocks per chain by default. A shorter infrastructure check can use `start "$work" --blocks 3`. Each start uses ephemeral Zebra state and a fresh lightwalletd cache. Stop validates each PID, executable, working directory and expected argument before sending SIGTERM. Downloaded tools, logs and indexer caches stay in the dedicated work directory. Treat it as disposable local build output.

## Check the desktop proposal path

After starting the two networks, keep their tips stationary at 110 blocks.
Use a checkout from [the desktop preparation guide](../README.md) with its Rust dependencies fetched.
In Bash, set `kit` to this directory's absolute path and run the following from the prepared wallet's `native/` directory.

```bash
set -euo pipefail
export QUANTUMLENS_REGTEST_NU8_PORT=19167 QUANTUMLENS_REGTEST_NU63_PORT=19067
export CARGO_PROFILE_TEST_OPT_LEVEL=0 CARGO_PROFILE_TEST_DEBUG=0
cargo test --frozen --lib --features zingolib/runtime-sapling-params,quantumlens-fixtures \
  loopback_regtest -- --ignored --nocapture --test-threads=1 | python3 -IB "$kit/check.py"
```

The wallet starts from a public test vector, checks the server's chain and branch,
syncs all 110 blocks and goes offline. Each selected input must match a confirmed
mining reward in the scanned wallet. The test compares the proposal, clears it
before signing, rejects reuse and exercises memo edits. No synthetic notes are
injected. Verify the nodes again and stop both pairs after testing.

The [recorded results](results.json) contain the six public test summaries used by
the Windows replay. Branch, height, block count and case are test metadata. No
wallet address, review ID, memo or selected note reference belongs in that file.

| NU8 payment | Recipient visibility | Fee in zatoshis | NU6.3 fee in zatoshis |
| --- | --- | ---: | ---: |
| Transparent, 0.25 ZEC | Address and amount public | 3,000 | 15,000 |
| Shielded, 0.05 ZEC | Address and amount hidden | 2,000 | 10,000 |
| Both, shielded first | Shielded amount unknown, public payment visible | 3,000 | 15,000 |

On NU6.3 the SDK declines all three estimates because NU8 is inactive. The fees
come from Zingo's proposals. These are sample results for these chains and inputs.

## Compare two proposals for one payment

The same unsigned tests also derive a transparent address and a Unified Address from a separate disposable recipient wallet. Both proposals pay **0.25 test ZEC** without a memo, using the same mined input and anchor. The wallet verifies the original selection before requesting the alternative. The SDK sees pool categories only. The test checks that an alternative cannot use the original approval, then creates and clears a fresh review for the edited payment.

| Network at height 110 | Original → alternative fee (zats) | Recommendation |
| --- | --- | --- |
| NU8 | 3,000 → 2,000 | The second proposal hides the recipient address and amount. Sender and change stay hidden. |
| NU6.3 | 15,000 → 10,000 | Unavailable. Both wallet proposals exist, but the model is inactive. |

`check.py` requires all six reviews and [both comparison records](comparisons.json) exactly once. Index 1 means the second proposal. A null index means no recommendation. Fees depend on the proposal and are independent of the privacy decision. A matching public receiver alone cannot establish ownership in a real payment. The test controls both recipient addresses by construction.

## Run only the unsigned checks on Windows

Use the [Windows test runner build](SIGNING.md#build-the-test-runner) and a fresh pair of 110-block fixtures in WSL Ubuntu. Use Node 22.18 or later. Set `$exe` to the verified test executable, `$work` to the absolute Linux fixture directory and `$digest` to the trusted build's SHA-256. Keep the WSL shell open.

```powershell
node integrations/zingo-pc/regtest/compare.mjs "$exe" "$work" "$digest"
if ($LASTEXITCODE) { throw "Unsigned comparison failed" }
```

The runner checks the binary digest, verifies both chains before and after the wallet tests and requires identical fixture state. It runs only `loopback_regtest_` and omits the signing opt-in even if set in the parent shell. Output contains build metadata, the review count and the two validated comparison summaries. Run `python3 -IB regtest.py stop "$work"` in WSL after testing, including on failure.

For actual signing, submission, block inclusion and recovery of the two recommended payments, use the [separate opt-in scenario](SIGNING.md#sign-the-recommended-payments) on fresh chains.

## Evidence and limits

Verification checks loopback listeners, the regtest genesis hash, active consensus branch, zero peers, an empty mempool and the presence of only a mining reward in every block. It also checks the indexer’s chain name, contiguous compact blocks from genesis, Ironwood commitment counts, tip hash and height against Zebra. Zebra labels the chain `test` on its blockchain-info RPC. The regtest genesis hash and lightwalletd’s `regtest` response distinguish these local fixtures. Heights come from actual blocks, independent of the node’s time-based estimate.

The verifier reads only network data. Wallet ownership, spendability, proposal behavior and UI behavior require separate client tests. Fresh runs produce new block hashes. Compare the chains’ activation schedules, counts, heights and balances across runs.
