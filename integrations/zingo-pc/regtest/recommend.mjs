// Run only on fresh disposable fixtures. The native recipient checks the
// amounts, memos and transaction IDs before emitting its final decision.
import { isDeepStrictEqual } from "node:util";
import {
  check,
  checkUnsigned,
  RegtestError,
  receipts,
  requireRecommendationOptIns,
} from "./sign.mjs";

const decisions = [
  { branch: "37a5165b", decision: "unavailable", recommendedIndex: null, received: 0 },
  { branch: "42e13092", decision: "recommended", recommendedIndex: 1, received: 2 },
];
const chains = {
  "37a5165b": { tip: 110, confirmed: 0, peers: 0, pending: 0 },
  "42e13092": { tip: 112, confirmed: 2, peers: 0, pending: 0 },
};

export async function runRecommendations({ run, mine, sha256 }) {
  const rows = [];
  const confirmed = {};
  // NU6.3 must complete without even a submission before NU8 can start.
  for (const expected of decisions) {
    const { branch, received } = expected;
    confirmed[branch] = [];
    const reader = receipts(branch, mine, confirmed[branch], Array(received).fill("recommended"));
    const filter = branch === "37a5165b" ? "recommended_regtest_nu63" : "recommended_regtest_nu8";
    let verified = false;
    await run(filter, (line) => {
      const event = line.match(
        /\b(Submitted regtest|Signed regtest|Recommendation verified)\b(.*)$/,
      );
      if (!event) return;
      check(event.index === 0 && !verified, "Unexpected recommendation event");
      if (event[1] !== "Recommendation verified") return reader.line(line);
      check(isDeepStrictEqual(JSON.parse(event[2]), expected), "Unexpected recommendation result");
      rows.push(...reader.finish());
      verified = true;
    });
    check(verified, "Missing recipient verification");
  }
  check(
    isDeepStrictEqual(mine("recommended-tips", confirmed), chains),
    "Unexpected recommended payment history",
  );
  return { platform: process.platform, arch: process.arch, sha256, rows, chains, decisions };
}

if (import.meta.main) {
  try {
    requireRecommendationOptIns(process.env);
    const session = await checkUnsigned(process.argv.slice(2));
    const report = await runRecommendations(session);
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    // Filesystem, subprocess and JSON errors can contain private paths or raw wallet data.
    console.error(error instanceof RegtestError ? error.message : "Regtest verification failed.");
    process.exitCode = 1;
  }
}
