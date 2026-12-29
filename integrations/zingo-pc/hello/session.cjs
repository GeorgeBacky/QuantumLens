const { isDeepStrictEqual: same } = require("node:util");
const fixtures = require("../regtest/results.json").filter((row) => row.branch === "42e13092");
const branch = "42e13092";
const amount = 25_000_000;
const fee = 2000;
const visible = fixtures.find((r) => r.case === "transparent").privacy;
const hidden = fixtures.find((r) => r.case === "shielded").privacy;
const requireMatch = (ok) => {
  if (!ok) throw new Error("Unexpected regtest state");
};
const request = (address) => ({ kind: "quantumlens-preview", payments: [{ address, amount }] });
const validId = (id) => typeof id === "string" && /^[a-f0-9]{32}$/.test(id);

// A failed grant can also mean the verifier timed out or was unavailable.
function denialStage(history) {
  return history.slice(-3).join(" ") === "prompt native-negative denied"
    ? "no-payment"
    : "denial-inconclusive";
}

function trial({ native, mine, spend, report, probe = false, denialOnly = false }) {
  let state = "new";
  let address, original, approved, current, initial;
  const ready = () => {
    const { fixtures: chains } = mine("verify");
    requireMatch(
      chains.length === 2 &&
        chains.every(
          (c, i) =>
            c.coinbase_count === 110 &&
            c.peer_count === 0 &&
            c.mempool_count === 0 &&
            c.grpc.indexed_height === 110 &&
            c.grpc.branch_id === ["37a5165b", branch][i],
        ),
    );
    if (initial) requireMatch(same(initial, chains));
    initial = chains;
  };
  return {
    async start(event) {
      requireMatch(state === "new");
      state = "opening";
      requireMatch(native.checkWindowsHello() === "available");
      ready();
      const { transparent, unified } = JSON.parse(await native.helloStart());
      requireMatch(typeof unified === "string" && unified.length > 0 && transparent !== unified);
      report("synced");
      const before = JSON.parse(await spend.send(event, JSON.stringify(request(transparent))));
      requireMatch(
        validId(before.reviewId) && before.fee === 3000 && same(before.privacy, visible),
      );
      original = before.reviewId;
      const change = JSON.parse(
        await spend.send(
          event,
          JSON.stringify({
            kind: "quantumlens-compare",
            reviewId: original,
            address: unified,
          }),
        ),
      );
      requireMatch(
        same(change, { decision: "recommended", recommendedIndex: 1, fee, privacy: hidden }),
      );
      requireMatch(JSON.parse(await spend.cancel(event, original)).discarded === true);
      address = unified;
      state = "compared";
      report("recommended");
      return address;
    },
    async preview(event, raw) {
      requireMatch(state === "compared" && same(JSON.parse(raw), request(address)));
      state = "reviewing";
      const review = JSON.parse(await spend.send(event, JSON.stringify(request(address))));
      const { reviewId } = review;
      requireMatch(
        validId(reviewId) &&
          reviewId !== original &&
          same(review, { reviewId, fee, privacy: hidden }),
      );
      current = review;
      state = "reviewed";
      report("reviewed");
      return JSON.stringify(review);
    },
    async cancel(event, id) {
      if (!current || id !== current.reviewId || state === "consumed") return;
      approved = undefined;
      current = undefined;
      state = "discarding";
      await spend.cancel(event, id);
      state = "compared";
      report("discarded");
    },
    async authorize(event, id) {
      if (probe || state !== "reviewed" || id !== current.reviewId) return false;
      state = "waiting";
      ready();
      const ok = await spend.authorize(event, id);
      if (state !== "waiting" || id !== current?.reviewId) return false;
      if (denialOnly) {
        state = "consumed";
        const discarded = JSON.parse(await spend.cancel(event, id));
        requireMatch(discarded.discarded === true);
        ready();
        report(ok ? "approval-discarded" : "no-payment");
        return false;
      }
      if (!ok) {
        ready();
        report("no-payment");
        state = "reviewed";
        return false;
      }
      approved = id;
      state = "approved";
      return true;
    },
    async confirm(event, raw) {
      requireMatch(!probe && !denialOnly && state === "approved" && approved === current?.reviewId);
      // Consume before any await. The renderer cannot change the approved request
      // or retry a spend with an uncertain result.
      state = "consumed";
      approved = undefined;
      const expected = {
        kind: "quantumlens-reviewed",
        payments: [{ address, amount }],
        ...current,
      };
      requireMatch(same(JSON.parse(raw), expected));
      ready();
      report("signing");
      const result = JSON.parse(await spend.confirm(event, JSON.stringify(expected)));
      requireMatch(Array.isArray(result?.txids) && result.txids.length === 1 && !result.error);
      const [txid] = result.txids;
      requireMatch(typeof txid === "string" && /^[a-f0-9]{64}$/.test(txid));
      report("submitted");
      requireMatch(
        same(mine("include", { branch, height: 111, txid }), { branch, height: 111, fee }),
      );
      report("mined");
      requireMatch(
        same(JSON.parse(await native.helloReceived(txid)), { height: 111, fee, received: 1 }),
      );
      requireMatch(
        same(mine("hello-tips", { "37a5165b": [], "42e13092": [txid] }), {
          "37a5165b": { tip: 110, confirmed: 0, peers: 0, pending: 0 },
          "42e13092": { tip: 111, confirmed: 1, peers: 0, pending: 0 },
        }),
      );
      report("confirmed");
      return JSON.stringify({ txids: [txid] });
    },
  };
}
module.exports = { denialStage, trial };
