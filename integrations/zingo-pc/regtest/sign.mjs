// The executable runs in the host OS. On Windows only the node fixtures and
// the inclusion check run in WSL. Keep all raw wallet output in memory.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { isDeepStrictEqual } from "node:util";

const fixtures = JSON.parse(readFileSync(join(import.meta.dirname, "results.json"), "utf8"));
const comparisons = JSON.parse(readFileSync(join(import.meta.dirname, "comparisons.json"), "utf8"));
const cases = ["transparent", "shielded", "mixed", "shield"];
const branches = ["37a5165b", "42e13092"];
const recommendedFilters = ["recommended_regtest_nu63", "recommended_regtest_nu8"];
const windows = process.platform === "win32";
const wsl = ["--distribution", "Ubuntu", "--exec"];
export class RegtestError extends Error {}
export const check = (condition, message) => {
  if (!condition) throw new RegtestError(message);
};

function command(program, args, input) {
  const result = spawnSync(program, args, {
    input,
    encoding: "utf8",
    windowsHide: true,
    timeout: 95000,
  });
  if (result.status !== 0) {
    const reason = result.stderr?.match(/ValueError: ([A-Za-z ]+)\r?\n?$/)?.[1];
    throw new Error(reason || "Local node validation failed. Check the isolated fixture.");
  }
  return result.stdout.trim();
}

export function miner(work) {
  const file = join(import.meta.dirname, "regtest.py");
  const script = windows ? command("wsl.exe", [...wsl, "wslpath", "-u", file]) : file;
  return (action, data) => {
    const args = ["-IB", script, action, work];
    const text = command(
      windows ? "wsl.exe" : "python3",
      windows ? [...wsl, "python3", ...args] : args,
      data && JSON.stringify(data),
    );
    return JSON.parse(text);
  };
}

export function verifyProposals(observed, expected = fixtures) {
  const pairs = branches.flatMap((branch) => cases.slice(0, 3).map((name) => [branch, name]));
  check(
    [observed, expected].every((rows) => rows.length === pairs.length),
    "Incomplete proposal set",
  );
  for (const [branch, name] of pairs) {
    const matches = (item) => item.branch === branch && item.case === name;
    const baseline = expected.filter(matches);
    check(
      baseline.length === 1 && isDeepStrictEqual(observed.filter(matches), baseline),
      "Pre-signing results differ from the replay",
    );
  }
}

export function verifyComparisons(observed) {
  const order = (a, b) => a.network.localeCompare(b.network);
  check(
    isDeepStrictEqual(comparisons.map((row) => row.network).sort(), ["NU6.3", "NU8"]) &&
      isDeepStrictEqual(observed.toSorted(order), comparisons.toSorted(order)),
    "Pre-signing comparisons differ from the replay",
  );
}

// Each submission must be followed by exactly one signed, mined and rescanned
// receipt. Carry only allowlisted test metadata forward to the output file.
export function receipts(branch, mine, confirmed, sequence = cases) {
  const rows = [];
  let pending;
  return {
    line(text) {
      const event = text.match(/^(Submitted|Signed) regtest\b(.*)$/);
      if (!event) return;
      const item = JSON.parse(event[2]);
      const height = 111 + rows.length;
      const name = sequence[rows.length];
      check(
        rows.length < sequence.length &&
          item.branch === branch &&
          item.height === height &&
          typeof item.txid === "string" &&
          /^[a-f0-9]{64}$/.test(item.txid),
        "Unexpected receipt",
      );
      if (event[1] === "Submitted") {
        check(!pending, "More than one submission in flight");
        const request = { branch, height, txid: item.txid };
        if (name === "recommended") {
          check(
            !confirmed.includes(item.txid) && isDeepStrictEqual(item, request),
            "Unexpected recommendation submission",
          );
        }
        const block = mine("include", request);
        check(block.branch === branch && block.height === height, "Unexpected block");
        if (name === "recommended") check(block.fee === 2000, "Unexpected recommended fee");
        pending = { id: item.txid, fee: block.fee };
        return;
      }
      check(pending && pending.id === item.txid && item.case === name, "Confirmation out of order");
      if (name === "recommended") {
        check(
          isDeepStrictEqual(Object.keys(item).sort(), [
            "branch",
            "case",
            "fee",
            "height",
            "privacy",
            "txid",
          ]),
          "Unexpected recommendation receipt fields",
        );
      }
      check(!confirmed.includes(item.txid), "Reused transaction identifier");
      check(
        Number.isSafeInteger(item.fee) && item.fee > 0 && item.fee === pending.fee,
        "Mined fee differs from the wallet",
      );
      const review = name === "recommended" ? "shielded" : name;
      const fixture = fixtures.find((f) => f.branch === branch && f.case === review);
      check(
        name === "shield"
          ? !item.privacy
          : fixture && isDeepStrictEqual(item.privacy, fixture.privacy),
        "Unexpected privacy assessment",
      );
      rows.push({
        branch,
        height,
        case: name,
        fee: item.fee,
        status: fixture?.privacy.status ?? "legacy",
      });
      confirmed.push(item.txid);
      pending = undefined;
    },
    finish() {
      check(!pending && rows.length === sequence.length, "Missing signed or mined confirmation");
      return rows;
    },
  };
}

export function requireRecommendationOptIns(source) {
  check(
    source.QUANTUMLENS_REGTEST_SIGN === "1" && source.QUANTUMLENS_REGTEST_RECOMMEND === "1",
    "Set both the signing and recommendation opt-ins for disposable regtest.",
  );
}

export function runnerEnvironment(filter, source) {
  // No shell, wallet path, custom indexer, inherited proxy or secret is needed.
  const env = {
    QUANTUMLENS_REGTEST_NU63_PORT: "19067",
    QUANTUMLENS_REGTEST_NU8_PORT: "19167",
    RAYON_NUM_THREADS: "6",
    NO_PROXY: "*",
  };
  if (recommendedFilters.includes(filter)) {
    requireRecommendationOptIns(source);
    env.QUANTUMLENS_REGTEST_SIGN = "1";
    env.QUANTUMLENS_REGTEST_RECOMMEND = "1";
  } else if (filter !== "loopback_regtest_") {
    check(
      ["signed_regtest_nu63", "signed_regtest_nu8"].includes(filter) &&
        source.QUANTUMLENS_REGTEST_SIGN === "1",
      "Missing explicit regtest signing opt-in or invalid test filter",
    );
    env.QUANTUMLENS_REGTEST_SIGN = "1";
  }
  for (const key of ["SystemRoot", "TEMP", "TMP", "TMPDIR"]) {
    if (source[key]) env[key] = source[key];
  }
  return env;
}

async function run(exe, filter, onLine) {
  const selection = recommendedFilters.includes(filter)
    ? ["--exact", `quantumlens_pc::tests::fixtures::${filter}`]
    : [filter];
  const child = spawn(exe, [...selection, "--ignored", "--nocapture", "--test-threads=1"], {
    env: runnerEnvironment(filter, process.env),
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    timeout: 1800000,
  });
  const done = new Promise((resolve) => {
    child.once("error", () => resolve(-1));
    child.once("close", resolve);
  });
  let location = "";
  const stderr = createInterface({ input: child.stderr });
  stderr.on("line", (line) => {
    const match = line.match(/quantumlens_pc_tests\.rs:\d+:\d+/);
    if (match) location = match[0];
  });
  try {
    for await (const line of createInterface({ input: child.stdout })) onLine(line);
    check((await done) === 0, `Native test failed for ${filter} ${location}`);
  } finally {
    if (child.exitCode === null) child.kill();
    await done;
  }
}

export async function checkUnsigned([binary, work, digest, ...rest]) {
  check(
    binary && work?.startsWith("/") && /^[a-f0-9]{64}$/i.test(digest) && !rest.length,
    "Supply the test executable, Linux fixture directory and trusted SHA-256.",
  );
  const exe = realpathSync(binary);
  const sha256 = createHash("sha256").update(readFileSync(exe)).digest("hex");
  check(sha256 === digest.toLowerCase(), "Unexpected test executable");
  const mine = miner(work);
  const preflight = mine("verify");
  check(
    preflight.fixtures.length === 2 &&
      preflight.fixtures.every(
        (f, index) => f.coinbase_count === 110 && f.grpc.branch_id === branches[index],
      ),
    "Start with fresh 110-block fixtures",
  );
  const seen = [];
  const compared = [];
  await run(exe, "loopback_regtest_", (line) => {
    const data = line.match(/Loopback regtest (\{.*\})$/);
    if (data) seen.push(JSON.parse(data[1]));
    const pair = line.match(/Comparison regtest (\{.*\})$/);
    if (pair) compared.push(JSON.parse(pair[1]));
  });
  verifyProposals(seen);
  verifyComparisons(compared);
  const after = mine("verify");
  check(isDeepStrictEqual(preflight.fixtures, after.fixtures), "Regtest changed during comparison");
  // Return only reviewed fixture fields for the report. Never forward raw wallet output.
  return {
    exe,
    run: (filter, onLine) => run(exe, filter, onLine),
    mine,
    sha256,
    report: {
      platform: process.platform,
      arch: process.arch,
      sha256,
      reviews: seen.length,
      comparisons,
    },
  };
}

async function main() {
  check(
    // biome-ignore lint/suspicious/noUndeclaredEnvVars: Manual opt-in outside Turbo. Never forward to build tasks.
    process.env.QUANTUMLENS_REGTEST_SIGN === "1",
    "Set the explicit signing opt-in to run signed regtest tests.",
  );
  const { exe, sha256, mine } = await checkUnsigned(process.argv.slice(2));
  console.error("Six unsigned reviews and two comparisons match the recorded fixtures.");
  const rows = [];
  const confirmed = {};
  for (const branch of branches) {
    confirmed[branch] = [];
    const reader = receipts(branch, mine, confirmed[branch]);
    const filter = branch === branches[0] ? "signed_regtest_nu63" : "signed_regtest_nu8";
    await run(exe, filter, (line) => {
      reader.line(line);
      if (line.startsWith("Signed regtest ")) console.error(`${filter} confirmed one transaction.`);
    });
    rows.push(...reader.finish());
  }
  const chains = mine("signed-tips", confirmed);
  console.log(
    JSON.stringify(
      { platform: process.platform, arch: process.arch, sha256, rows, chains },
      null,
      2,
    ),
  );
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error instanceof SyntaxError ? "Invalid fixture response" : error.message);
    process.exitCode = 1;
  });
}
