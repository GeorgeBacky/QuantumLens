"""Compare sanitized Rust test output with the six reviewed replay fixtures."""
import json
import sys
from pathlib import Path


expected = json.loads(Path(__file__).with_name("results.json").read_text(encoding="utf-8"))
observed = []
for line in sys.stdin:
    _, marker, payload = line.partition("Loopback regtest ")
    if marker:
        observed.append(json.loads(payload))


def key(row):
    return row["branch"], row["case"]


required = {(branch, case) for branch in ("37a5165b", "42e13092")
            for case in ("transparent", "shielded", "mixed")}
if (len(expected) != 6 or {key(row) for row in expected} != required or
        sorted(observed, key=key) != sorted(expected, key=key)):
    sys.exit("Unexpected regtest results. Review the local test output before replacing fixtures.")
print("Six Zingo proposal results match the offline replay.")
