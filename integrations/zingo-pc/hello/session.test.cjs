const assert = require("node:assert/strict");
const test = require("node:test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { createSpend } = require("./spend.cjs");
const { denialStage, trial } = require("./session.cjs");
const samples = require("../regtest/results.json").filter((r) => r.branch === "42e13092");
const source = readFileSync(join(process.env.QL_DESKTOP, "public/electron.js"), "utf8");
const event = { sender: { id: 1 } };
const fixed = { address: "fixture-ua", amount: 25_000_000 };
const preview = JSON.stringify({ kind: "quantumlens-preview", payments: [fixed] });
const id = "7".repeat(64);

function setup({
  verified = true,
  wrongFee = false,
  badReceipt = false,
  probe = false,
  denialOnly = false,
} = {}) {
  const log = [];
  let submissions = 0;
  const native = {
    helloStart: async () => JSON.stringify({ transparent: "fixture-t", unified: fixed.address }),
    checkWindowsHello: () => "available",
    verifyWindowsUser: async () => ({ success: verified }),
    async send(raw) {
      const input = JSON.parse(raw);
      if (input.kind === "quantumlens-discard") return '{"discarded":true}';
      if (input.kind === "quantumlens-compare")
        return JSON.stringify({
          decision: "recommended",
          recommendedIndex: 1,
          fee: 2000,
          privacy: samples[1].privacy,
        });
      const publicRow = input.payments[0].address === "fixture-t";
      const { privacy, fee } = samples[publicRow ? 0 : 1];
      return JSON.stringify({
        reviewId: publicRow ? "a".repeat(32) : "b".repeat(32),
        fee: !publicRow && wrongFee ? fee + 10 : fee,
        privacy,
      });
    },
    async confirm() {
      submissions++;
      return JSON.stringify({ txids: [id] });
    },
    helloReceived: async () =>
      JSON.stringify({ height: 111, fee: 2000, received: badReceipt ? 0 : 1 }),
  };
  const mine = (op, request) => {
    if (op === "verify")
      return {
        fixtures: ["37a5165b", "42e13092"].map((branch_id) => ({
          coinbase_count: 110,
          peer_count: 0,
          mempool_count: 0,
          grpc: { branch_id, indexed_height: 110 },
        })),
      };
    if (op === "include") {
      assert.deepEqual(request, { branch: "42e13092", height: 111, txid: id });
      return { branch: "42e13092", height: 111, fee: 2000 };
    }
    assert.equal(op, "hello-tips");
    assert.deepEqual(request, { "37a5165b": [], "42e13092": [id] });
    return {
      "37a5165b": { tip: 110, confirmed: 0, peers: 0, pending: 0 },
      "42e13092": { tip: 111, confirmed: 1, peers: 0, pending: 0 },
    };
  };
  const report = (stage) => log.push(stage);
  const spend = createSpend({
    source,
    BrowserWindow: { getAllWindows: () => [] },
    native,
    onAuth: report,
    denialOnly,
  });
  const app = trial({ native, mine, spend, report, probe, denialOnly });
  return { app, log, submissions: () => submissions };
}

async function review(app) {
  const recipient = await app.start(event);
  assert.equal(recipient, fixed.address);
  const result = JSON.parse(await app.preview(event, preview));
  return { ...result, kind: "quantumlens-reviewed", payments: [fixed] };
}

test("the approved fresh review can reach the miner and recipient exactly once", async () => {
  const { app, log, submissions } = setup();
  const fresh = await review(app);
  assert.equal(await app.authorize(event, "a".repeat(32)), false);
  assert.equal(await app.authorize(event, fresh.reviewId), true);
  const payload = JSON.stringify(fresh);
  assert.equal(JSON.parse(await app.confirm(event, payload)).txids.length, 1);
  await assert.rejects(app.confirm(event, payload));
  assert.equal(submissions(), 1);
  assert.deepEqual(
    log.filter((x) => ["prompt", "verified", "confirmed"].includes(x)),
    ["prompt", "verified", "confirmed"],
  );
});

test("probe, denial and edited payment never submit", async () => {
  for (const opts of [{ probe: true }, { verified: false }, {}]) {
    const { app, submissions, log } = setup(opts);
    const fresh = await review(app);
    const allowed = await app.authorize(event, fresh.reviewId);
    assert.equal(allowed, !opts.probe && opts.verified !== false);
    if (allowed) fresh.payments = [{ ...fixed, amount: 1 }];
    await assert.rejects(app.confirm(event, JSON.stringify(fresh)));
    if (opts.probe) assert.ok(!log.includes("prompt"));
    assert.equal(submissions(), 0);
  }
});

test("the cancellation screen needs an explicit native negative for this prompt", () => {
  for (const stages of [
    ["unavailable"],
    ["prompt", "denied"],
    ["prompt", "native-negative", "denied", "prompt", "denied"],
    ["prompt", "verified"],
  ]) {
    assert.equal(denialStage(stages), "denial-inconclusive");
  }
  assert.equal(denialStage(["reviewed", "prompt", "native-negative", "denied"]), "no-payment");
});

test("the denial-only run consumes the review and never signs, even after an approval", async () => {
  for (const verified of [false, true]) {
    const { app, log, submissions } = setup({ denialOnly: true, verified });
    const fresh = await review(app);
    assert.equal(await app.authorize(event, fresh.reviewId), false);
    assert.equal(await app.authorize(event, fresh.reviewId), false);
    await assert.rejects(app.confirm(event, JSON.stringify(fresh)));
    assert.deepEqual(
      log.slice(4),
      verified ? ["verified", "approval-discarded"] : ["native-negative", "denied", "no-payment"],
    );
    assert.equal(submissions(), 0);
  }
});

test("stop before approval if the fresh fee differs from the recommendation", async () => {
  const { app, log } = setup({ wrongFee: true });
  await assert.rejects(review(app));
  assert.ok(!log.includes("prompt"));
});

test("a missing recipient receipt leaves the attempt consumed and unconfirmed", async () => {
  const { app, submissions, log } = setup({ badReceipt: true });
  const fresh = await review(app);
  assert.equal(await app.authorize(event, fresh.reviewId), true);
  await assert.rejects(app.confirm(event, JSON.stringify(fresh)));
  await assert.rejects(app.confirm(event, JSON.stringify(fresh)));
  assert.equal(submissions(), 1);
  assert.ok(!log.includes("confirmed"));
});
