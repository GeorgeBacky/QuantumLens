import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import test from "node:test";
import comparisons from "./comparisons.json" with { type: "json" };
import { runRecommendations } from "./recommend.mjs";
import fixtures from "./results.json" with { type: "json" };
import {
  checkUnsigned,
  receipts,
  runnerEnvironment,
  verifyComparisons,
  verifyProposals,
} from "./sign.mjs";

const branch = "42e13092";
const optIns = { QUANTUMLENS_REGTEST_SIGN: "1", QUANTUMLENS_REGTEST_RECOMMEND: "1" };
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
    ...optIns,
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

test("only the two recommended tests receive both explicit opt-ins", () => {
  for (const suffix of ["nu63", "nu8"]) {
    const filter = `recommended_regtest_${suffix}`;
    const legacy = runnerEnvironment(`signed_regtest_${suffix}`, optIns);
    assert.equal(legacy.QUANTUMLENS_REGTEST_SIGN, "1");
    assert.equal(legacy.QUANTUMLENS_REGTEST_RECOMMEND, undefined);
    for (const key of Object.keys(optIns)) {
      assert.throws(() => runnerEnvironment(filter, { ...optIns, [key]: "true" }));
    }
    assert.deepEqual(runnerEnvironment(filter, { ...optIns, SECRET: "private" }), {
      ...legacy,
      ...optIns,
    });
  }
  for (const filter of ["recommended_regtest_", "recommended_regtest_nu8x", "regtest_"]) {
    assert.throws(() => runnerEnvironment(filter, optIns));
  }
});

test("recommend.mjs checks both opt-ins before verifying the executable", () => {
  const invoke = (env, file = import.meta.filename) =>
    spawnSync(
      process.execPath,
      [join(import.meta.dirname, "recommend.mjs"), file, "/fixture", "0".repeat(64)],
      {
        env: { ...process.env, ...env },
        encoding: "utf8",
        windowsHide: true,
      },
    );
  for (const key of Object.keys(optIns)) {
    const result = invoke({ ...optIns, [key]: "0" });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /opt-in/);
  }
  const result = invoke(optIns);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Unexpected test executable/);
  const missing = invoke(optIns, join(import.meta.filename, "private-wallet-path"));
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, "");
  assert.doesNotMatch(missing.stderr, /private-wallet-path/);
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

const unavailable = {
  branch: "37a5165b",
  decision: "unavailable",
  recommendedIndex: null,
  received: 0,
};
const recommended = { branch, decision: "recommended", recommendedIndex: 1, received: 2 };
const verified = (row) => `Recommendation verified ${JSON.stringify(row)}`;
const chains = {
  "37a5165b": { tip: 110, confirmed: 0, peers: 0, pending: 0 },
  "42e13092": { tip: 112, confirmed: 2, peers: 0, pending: 0 },
};
const first = { branch, height: 111, txid: "a".repeat(64) };
const second = { branch, height: 112, txid: "b".repeat(64) };
const receipt = { case: "recommended", fee: 2000, privacy: examples[1].privacy };
const nu8 = [
  submit(first),
  sign({ ...first, ...receipt }),
  submit(second),
  sign({ ...second, ...receipt }),
  verified(recommended),
];

function recommendationHarness({
  inactive = [verified(unavailable)],
  active = nu8,
  fee = 2000,
  tips = chains,
  fail,
} = {}) {
  const calls = [];
  return {
    calls,
    sha256: "c".repeat(64),
    async run(filter, onLine) {
      calls.push(filter);
      onLine("private wallet output");
      for (const line of filter === "recommended_regtest_nu63" ? inactive : active) onLine(line);
      if (fail === filter) throw new Error("Native test failed");
    },
    mine(action, data) {
      calls.push([action, structuredClone(data)]);
      if (action === "include") return { branch, height: data.height, fee };
      return tips;
    },
  };
}

test("recommendations confirm only the two NU8 payments and publish no wallet output", async () => {
  const session = recommendationHarness();
  const report = await runRecommendations(session);
  assert.deepEqual(session.calls, [
    "recommended_regtest_nu63",
    "recommended_regtest_nu8",
    ["include", first],
    ["include", second],
    ["recommended-tips", { "37a5165b": [], "42e13092": [first.txid, second.txid] }],
  ]);
  assert.deepEqual(report, {
    platform: process.platform,
    arch: process.arch,
    sha256: session.sha256,
    rows: [
      { branch, height: 111, case: "recommended", fee: 2000, status: "modeled" },
      { branch, height: 112, case: "recommended", fee: 2000, status: "modeled" },
    ],
    decisions: [unavailable, recommended],
    chains,
  });
});

test("a missing, repeated, failed or unexpected NU6.3 outcome blocks NU8 and all mining", async () => {
  const ok = verified(unavailable);
  for (const inactive of [
    [],
    [ok, ok],
    [verified(recommended)],
    [verified({ ...unavailable, received: 1 })],
    [submit({ ...first, branch: unavailable.branch }), ok],
    [ok, sign(first)],
    [`test ... ${submit(first)}`, ok],
    ["Recommendation verified", ok],
  ]) {
    const session = recommendationHarness({ inactive });
    await assert.rejects(runRecommendations(session));
    assert.deepEqual(session.calls, ["recommended_regtest_nu63"]);
  }
  const failed = recommendationHarness({ fail: "recommended_regtest_nu63" });
  await assert.rejects(runRecommendations(failed));
  assert.deepEqual(failed.calls, ["recommended_regtest_nu63"]);
});

test("reject unexpected submissions before mining, including reuse at a later height", async () => {
  for (const [prefix, bad, inclusions] of [
    [[], second, 0],
    [[], { ...first, branch: unavailable.branch }, 0],
    [[], { ...first, txid: "bad" }, 0],
    [[], { ...first, case: "transparent" }, 0],
    [nu8.slice(0, 1), first, 1],
    [nu8.slice(0, 2), { ...second, txid: first.txid }, 1],
    [nu8.slice(0, 4), { branch, height: 113, txid: "d".repeat(64) }, 2],
  ]) {
    const session = recommendationHarness({ active: [...prefix, submit(bad)] });
    await assert.rejects(runRecommendations(session));
    assert.equal(session.calls.length, 2 + inclusions);
  }
});

test("require exact signed receipts, recipient verification, and both audited tips", async () => {
  for (const change of [
    { txid: second.txid },
    { height: 112 },
    { branch: unavailable.branch },
    { case: "shielded" },
    { fee: 3000 },
    { privacy: examples[0].privacy },
    { memo: "private" },
  ]) {
    const active = [submit(first), sign({ ...first, ...receipt, ...change }), ...nu8.slice(2)];
    await assert.rejects(runRecommendations(recommendationHarness({ active, fee: change.fee })));
  }
  for (const active of [
    nu8.slice(1),
    nu8.slice(0, 4),
    [...nu8, verified(recommended)],
    [verified(recommended), ...nu8.slice(0, 4)],
    [...nu8.slice(0, 4), verified({ ...recommended, recommendedIndex: true })],
    [...nu8.slice(0, 4), verified({ ...recommended, received: 1 })],
    [...nu8.slice(0, 4), verified({ ...recommended, secret: "private" })],
  ]) {
    await assert.rejects(runRecommendations(recommendationHarness({ active })));
  }
  for (const input of [
    { fee: 3000 },
    { fail: "recommended_regtest_nu8" },
    { tips: { ...chains, [branch]: { ...chains[branch], pending: 1 } } },
    { tips: { ...chains, txid: first.txid } },
  ]) {
    await assert.rejects(runRecommendations(recommendationHarness(input)));
  }
});
