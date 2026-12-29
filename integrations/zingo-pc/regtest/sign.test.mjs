import assert from "node:assert/strict";
import test from "node:test";
import comparisons from "./comparisons.json" with { type: "json" };
import fixtures from "./results.json" with { type: "json" };
import {
  checkUnsigned,
  receipts,
  runnerEnvironment,
  verifyComparisons,
  verifyProposals,
} from "./sign.mjs";

const branch = "42e13092";
const examples = [
  ...fixtures.filter((row) => row.branch === branch),
  { branch, case: "shield", fee: 3000 },
].map((row, i) => ({ ...row, height: 111 + i, txid: (i + 1).toString().repeat(64) }));
const submit = (row) => `Submitted regtest ${JSON.stringify(row)}`;
const sign = (row) => `Signed regtest ${JSON.stringify(row)}`;
function harness() {
  const confirmed = [];
  const reader = receipts(
    branch,
    (action, data) => {
      assert.equal(action, "include");
      assert.deepEqual(Object.keys(data).sort(), ["branch", "height", "txid"]);
      return { branch, height: data.height, fee: examples[data.height - 111].fee };
    },
    confirmed,
  );
  return { ...reader, confirmed };
}

test("the unsigned runner has fixed endpoints and no signing opt-in or inherited secrets", () => {
  const env = runnerEnvironment("loopback_regtest_", {
    TEMP: "temp",
    QUANTUMLENS_REGTEST_SIGN: "1",
    QUANTUMLENS_REGTEST_NU8_PORT: "9999",
    HTTP_PROXY: "private",
    SECRET: "private",
  });
  assert.deepEqual(env, {
    TEMP: "temp",
    QUANTUMLENS_REGTEST_NU63_PORT: "19067",
    QUANTUMLENS_REGTEST_NU8_PORT: "19167",
    RAYON_NUM_THREADS: "6",
    NO_PROXY: "*",
  });
  assert.throws(() => runnerEnvironment("", {}));
  assert.throws(() => runnerEnvironment("signed_regtest_nu8", {}));
  assert.equal(
    runnerEnvironment("signed_regtest_nu63", { QUANTUMLENS_REGTEST_SIGN: "1" })
      .QUANTUMLENS_REGTEST_SIGN,
    "1",
  );
});

test("reject a wrong executable digest before contacting a node", async () => {
  await assert.rejects(
    checkUnsigned([import.meta.filename, "/fixture", "0".repeat(64)]),
    /Unexpected test executable/,
  );
});

test("require every proposal exactly once before signing", () => {
  verifyProposals(fixtures.toReversed());
  for (const bad of [[], fixtures.slice(1), [fixtures[1], ...fixtures.slice(1)]]) {
    assert.throws(() => verifyProposals(bad));
    assert.throws(() => verifyProposals(fixtures, bad));
  }
});

test("require both unsigned comparisons and the exact recommendation before signing", () => {
  verifyComparisons(comparisons.toReversed());
  const [inactive, active] = comparisons;
  for (const bad of [
    [inactive],
    [active, active],
    [...comparisons, active],
    [inactive, { ...active, recommendedIndex: true }],
    [inactive, { ...active, decision: "tradeoff" }],
    [inactive, { ...active, address: "unexpected" }],
  ]) {
    assert.throws(() => verifyComparisons(bad));
  }
});

test("require an exact ordered match with each inclusion, never a partial success", () => {
  const first = examples[0];
  assert.throws(() => harness().line(sign(first)));
  assert.throws(() => harness().line(submit(examples[1])));
  assert.throws(() => harness().line(submit({ ...first, branch: "37a5165b" })));
  const reader = harness();
  reader.line(submit(first));
  assert.throws(() => reader.line(submit(first)));
  for (const change of [{ txid: "f".repeat(64) }, { fee: 1 }, { privacy: {} }, { case: "shield" }])
    assert.throws(() => reader.line(sign({ ...first, ...change })));
  assert.throws(() => reader.finish());
  reader.line(sign(first));
  assert.throws(() => reader.finish());
  const reused = { ...examples[1], txid: first.txid };
  reader.line(submit(reused));
  assert.throws(() => reader.line(sign(reused)));
});

test("compare transaction identifiers privately and emit only public scenario metadata", () => {
  const reader = harness();
  for (const example of examples) {
    reader.line(submit(example));
    reader.line(sign({ ...example, memo: "not for reporting" }));
  }
  assert.deepEqual(
    reader.confirmed,
    examples.map((row) => row.txid),
  );
  const rows = reader.finish();
  assert.equal(rows.length, 4);
  for (const row of rows)
    assert.deepEqual(Object.keys(row).sort(), ["branch", "case", "fee", "height", "status"]);
  assert.doesNotMatch(JSON.stringify(rows), /not for reporting|[0-9a-f]{64}/);
});
