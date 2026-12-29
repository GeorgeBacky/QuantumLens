// Set QL_DESKTOP to the prepared trial checkout. Only its JS source is read.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { describe, test } = require("node:test");
const { createSpend } = require("./spend.cjs");

const desktop = process.env.QL_DESKTOP;
const source = desktop && readFileSync(join(desktop, "public", "electron.js"), "utf8");
const first = { sender: { id: 1 } };
const other = { sender: { id: 2 } };
const payments = [{ address: "fixture", amount: 5 }];
const preview = JSON.stringify({ kind: "quantumlens-preview", payments });
const review = { reviewId: "review-a", fee: 2000, privacy: { status: "modeled" } };
const payload = JSON.stringify({ kind: "quantumlens-reviewed", payments, ...review });
const tx = '{"txids":["fixture"]}';

function fixture(overrides = {}, denialOnly = false) {
  const states = [];
  const calls = [];
  const win = { blur: () => calls.push("blur"), focus: () => calls.push("focus") };
  const native = {
    checkWindowsHello: () => "available",
    verifyWindowsUser: async (reason) => {
      calls.push(reason);
      return { success: true };
    },
    send: async (raw) => {
      calls.push(["send", raw]);
      return JSON.stringify(review);
    },
    confirm: async (raw) => {
      calls.push(["confirm", raw]);
      return tx;
    },
    ...overrides,
  };
  const spend = createSpend({
    source,
    BrowserWindow: { getAllWindows: () => [win] },
    native,
    denialOnly,
    onAuth: (state) => states.push(state),
  });
  return { ...spend, calls, states };
}

describe(
  "prepared Windows Hello spend handlers",
  {
    skip: !desktop && "Set QL_DESKTOP to a prepared Zingo PC trial",
  },
  () => {
    test("requires the pinned handler source before evaluating any code", () => {
      assert.throws(() =>
        createSpend({ source: source.replace("verifyDeviceUser", "unexpected") }),
      );
    });

    test("preview and comparison reach send, but legacy proposals and bare grants cannot", async () => {
      const app = fixture();
      const compare = JSON.stringify({
        kind: "quantumlens-compare",
        reviewId: review.reviewId,
        address: "alternative",
      });
      assert.deepEqual(JSON.parse(await app.send(first, preview)), review);
      assert.ok(JSON.parse(await app.send(other, compare)).error);
      await app.send(first, compare);
      assert.ok(JSON.parse(await app.send(first, JSON.stringify(payments))).error);
      assert.ok(JSON.parse(await app.send(first, "{malformed")).error);
      assert.equal(await app.authorize(first), false);
      assert.equal(await app.authorize(first, review.reviewId, "extra"), false);
      assert.deepEqual(app.calls, [
        ["send", preview],
        ["send", compare],
      ]);
    });

    test("one verified approval forwards only its own window's reviewed payload once", async () => {
      const app = fixture();
      assert.ok(JSON.parse(await app.confirm(first, payload)).error);
      assert.equal(await app.authorize(first, review.reviewId), true);
      assert.ok(JSON.parse(await app.confirm(other, payload)).error);
      assert.ok(
        JSON.parse(await app.confirm(first, payload.replace("review-a", "review-b"))).error,
      );
      assert.ok(JSON.parse(await app.confirm(first)).error);
      assert.ok(JSON.parse(await app.confirm(first, payload, "extra")).error);
      assert.equal(await app.confirm(first, payload), tx);
      assert.ok(JSON.parse(await app.confirm(first, payload)).error);
      assert.deepEqual(app.states, ["prompt", "verified"]);
      assert.deepEqual(app.calls, ["blur", "Authorize transaction", "focus", ["confirm", payload]]);
    });

    test("denial-only never forwards an approved spend or counts an invalid reply as a native denial", async () => {
      const app = fixture({}, true);
      assert.equal(await app.authorize(first, review.reviewId), true);
      assert.ok(JSON.parse(await app.confirm(first, payload)).error);
      assert.deepEqual(app.calls, ["blur", "Authorize transaction", "focus"]);
      assert.deepEqual(app.states, ["prompt", "verified"]);
      const invalid = fixture({ verifyWindowsUser: async () => ({}) }, true);
      assert.equal(await invalid.authorize(first, review.reviewId), false);
      assert.deepEqual(invalid.states, ["prompt", "denied"]);
    });

    test("an unavailable, missing, or failing probe cannot fall back to a dialog", async () => {
      for (const overrides of [
        { checkWindowsHello: undefined },
        { checkWindowsHello: () => "not_configured" },
        {
          checkWindowsHello: () => {
            throw new Error("private");
          },
        },
        { verifyWindowsUser: undefined },
      ]) {
        const app = fixture(overrides);
        assert.equal(await app.authorize(first, review.reviewId), false);
        assert.ok(JSON.parse(await app.confirm(first, payload)).error);
        assert.deepEqual(app.states, ["unavailable"]);
        assert.deepEqual(app.calls, []);
      }
    });

    test("only a boolean successful verification can grant a spend", async () => {
      for (const verifyWindowsUser of [
        async () => ({ success: false }),
        async () => ({ success: "true" }),
        async () => undefined,
        async () => {
          throw new Error("private");
        },
      ]) {
        const app = fixture({ verifyWindowsUser });
        assert.equal(await app.authorize(first, review.reviewId), false);
        assert.ok(JSON.parse(await app.confirm(first, payload)).error);
        assert.deepEqual(app.states, ["prompt", "denied"]);
        assert.deepEqual(app.calls, ["blur", "focus"]);
      }
    });

    test("both a declined prompt and a failed native confirm require fresh verification", async () => {
      let attempts = 0;
      let submissions = 0;
      const app = fixture({
        verifyWindowsUser: async () => ({ success: ++attempts > 1 }),
        confirm: async () => (++submissions === 1 ? '{"error":"stale"}' : tx),
      });
      assert.equal(await app.authorize(first, review.reviewId), false);
      assert.ok(JSON.parse(await app.confirm(first, payload)).error);
      assert.equal(await app.authorize(first, review.reviewId), true);
      assert.equal(JSON.parse(await app.confirm(first, payload)).error, "stale");
      assert.ok(JSON.parse(await app.confirm(first, payload)).error);
      assert.equal(submissions, 1);
      assert.equal(await app.authorize(first, "review-b"), true);
      assert.equal(await app.confirm(first, payload.replace("review-a", "review-b")), tx);
      assert.deepEqual(app.states, [
        "prompt",
        "denied",
        "prompt",
        "verified",
        "prompt",
        "verified",
      ]);
      assert.equal(submissions, 2);
    });

    test("cancelling while Hello is open rejects late success and blocks competing prompts", async () => {
      const started = Promise.withResolvers();
      const answer = Promise.withResolvers();
      const app = fixture({
        verifyWindowsUser: () => {
          started.resolve();
          return answer.promise;
        },
      });
      const pending = app.authorize(first, review.reviewId);
      await started.promise;
      assert.equal(await app.authorize(other, "review-b"), false);
      await app.cancel(first, review.reviewId);
      answer.resolve({ success: true });
      assert.equal(await pending, false);
      assert.ok(JSON.parse(await app.confirm(first, payload)).error);
      assert.deepEqual(app.states, ["prompt", "denied"]);
      const discard = JSON.stringify({ kind: "quantumlens-discard", reviewId: review.reviewId });
      assert.deepEqual(app.calls, ["blur", ["send", discard], "focus"]);
    });

    test("the owning window can revoke a verified grant before submission", async () => {
      const app = fixture();
      assert.equal(await app.authorize(first, review.reviewId), true);
      await app.cancel(first, review.reviewId);
      assert.ok(JSON.parse(await app.confirm(first, payload)).error);
      assert.equal(
        app.calls.some((call) => call[0] === "confirm"),
        false,
      );
    });

    test("a timed-out Hello result cannot approve a later attempt", async (t) => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      const started = Promise.withResolvers();
      const answer = Promise.withResolvers();
      let attempts = 0;
      const app = fixture({
        verifyWindowsUser: () => {
          started.resolve();
          return ++attempts === 1 ? answer.promise : { success: false };
        },
      });
      const pending = app.authorize(first, review.reviewId);
      await started.promise;
      t.mock.timers.tick(60_000);
      assert.equal(await pending, false);
      assert.equal(await app.authorize(first, review.reviewId), false);
      assert.equal(attempts, 1);
      answer.resolve({ success: true });
      await answer.promise;
      assert.equal(await app.authorize(first, review.reviewId), false);
      assert.ok(JSON.parse(await app.confirm(first, payload)).error);
      assert.deepEqual(app.states, ["prompt", "denied", "prompt", "denied"]);
      assert.deepEqual(app.calls, ["blur", "focus", "blur", "focus"]);
    });
  },
);
