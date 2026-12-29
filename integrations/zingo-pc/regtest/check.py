"""Check sanitized unsigned wallet reviews and comparisons against the offline replay."""
import json
import sys
from pathlib import Path


reviews, comparisons = [], []
for line in sys.stdin:
    for label, rows in (("Loopback regtest ", reviews), ("Comparison regtest ", comparisons)):
        _, marker, payload = line.partition(label)
        if marker:
            rows.append(json.loads(payload))


def check(filename, observed, field, required):
    expected = json.loads(Path(__file__).with_name(filename).read_text(encoding="utf-8"))

    def canonical(rows):
        # Ignore order, keep duplicates and distinguish JSON true from index 1.
        return sorted(json.dumps(row, sort_keys=True) for row in rows)

    if (len(expected) != len(required) or
            {(row[field], row["case"]) for row in expected} != required or
            canonical(observed) != canonical(expected)):
        sys.exit(f"Unexpected regtest data for {filename}. Review the test locally.")


check("results.json", reviews, "branch",
      {(branch, case) for branch in ("37a5165b", "42e13092")
       for case in ("transparent", "shielded", "mixed")})
check("comparisons.json", comparisons, "network",
      {(network, "same-recipient") for network in ("NU6.3", "NU8")})
print("Six Zingo reviews and two comparisons match the recorded fixtures.")
