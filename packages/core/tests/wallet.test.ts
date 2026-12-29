import {
  assessWallet,
  encodeWalletSummary,
  parseWalletSummary,
  type WalletSummary,
} from "@quantumlens/core";
import { expect, it } from "vitest";

const wallet: WalletSummary = {
  schemaVersion: 1,
  network: "mainnet",
  syncComplete: true,
  pools: { transparent: true, ironwood: true, sapling: true, orchard: true, sprout: false },
};
it("only models reported pools using the real visibility engine", () => {
  const review = assessWallet(wallet);
  expect(review.status).toBe("reviewed");
  expect(review.findings).toEqual([
    "publicFunds",
    "saplingLimits",
    "orchardLimits",
    "shieldedFunds",
  ]);
  expect(review.unknown).toEqual([]);
  expect(
    review.examples.map(({ from, sender, amount, recipient, fee }) => [
      from,
      sender,
      amount,
      recipient,
      fee,
    ]),
  ).toEqual([
    ["transparent", "public", "inferable", "hidden", "public"],
    ["sapling", "hidden", "inferable", "hidden", "public"],
    ["orchard", "hidden", "inferable", "hidden", "public"],
    ["ironwood", "hidden", "hidden", "hidden", "public"],
  ]);
});
it("handles unknown and unsupported pools without assigning them a balance or route", () => {
  const review = assessWallet({
    ...wallet,
    pools: { ...wallet.pools, ironwood: false, sapling: null, sprout: true },
  });
  expect(review.status).toBe("partial");
  expect(review.unknown).toEqual(["sapling"]);
  expect(review.findings).toEqual(["sproutLimits", "publicFunds", "orchardLimits", "missingPools"]);
  expect(review.examples.map((x) => x.from)).toEqual(["transparent", "orchard"]);
});
it("reports an empty checklist without certifying an empty wallet", () => {
  const result = assessWallet({
    ...wallet,
    pools: { transparent: false, sapling: false, orchard: false, ironwood: false, sprout: false },
  });
  expect(result.findings).toEqual(["noneReported"]);
  expect(result.examples).toEqual([]);
});
it.each([null, false])("withholds findings and comparisons if sync is %s", (syncComplete) => {
  expect(assessWallet({ ...wallet, syncComplete })).toMatchObject({
    status: "syncRequired",
    findings: [syncComplete === false ? "finishSync" : "confirmSync"],
    examples: [],
  });
});
it("round-trips only the five flags, network, sync and format version", () => {
  const file = encodeWalletSummary(wallet);
  expect(JSON.parse(file)).toEqual(wallet);
  expect(parseWalletSummary(file)).toEqual(wallet);
  expect(parseWalletSummary(JSON.stringify(wallet, null, 2))).toEqual(wallet);
  expect(parseWalletSummary(JSON.stringify({ ...wallet, syncComplete: null }))).toMatchObject({
    syncComplete: null,
  });
});
it("rejects extra wallet fields, malformed summaries and other networks with a generic error", () => {
  for (const bad of [
    { ...wallet, address: "sensitive-sample" },
    { ...wallet, network: "testnet" },
    { ...wallet, schemaVersion: 2 },
    { ...wallet, syncComplete: "yes" },
    { ...wallet, pools: { ...wallet.pools, amount: "1.2" } },
    { ...wallet, pools: { ...wallet.pools, sapling: undefined } },
    { ...wallet, pools: { ...wallet.pools, orchard: 42 } },
    { ...wallet, pools: { ...wallet.pools, sprout: { hasFunds: true } } },
    null,
    [],
  ]) {
    expect(parseWalletSummary(JSON.stringify(bad))).toBeNull();
    expect(() => assessWallet(bad as WalletSummary)).toThrow(/^Invalid wallet summary$/);
    expect(() => encodeWalletSummary(bad as WalletSummary)).toThrow(/^Invalid wallet summary$/);
  }
});
it("rejects oversized, duplicate-key and ambiguous file content", () => {
  const text = JSON.stringify(wallet);
  for (const value of [
    text + " ".repeat(4096),
    "bad",
    text.replace("{", '{"network":"testnet",'),
    text.replace('"sapling":', '"sapling":false,"sapling":'),
    text.replace('"sapling":', '"s\\u0061pling":false,"sapling":'),
    text.replace("{", '{"__proto__":{},'),
    text + text,
  ])
    expect(parseWalletSummary(value)).toBeNull();
});
