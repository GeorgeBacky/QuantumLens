/** Dated mainnet references, newest first. See https://zips.z.cash/zip-0280,
 * https://zips.z.cash/zip-0259 and https://zips.z.cash/zip-0258.
 * Activation heights are inclusive. This list cannot detect new upgrades. */
export const reviewedOn = "2026-12-28";
export const mainnetUpgrades = Object.freeze([
  Object.freeze({
    name: "NU8",
    height: 3685000,
    branch: "42E13092",
    date: "2026-12-17",
    zip: 280,
  } as const),
  Object.freeze({
    name: "NU7",
    height: 3543405,
    branch: "77190AD9",
    date: "2026-11-06",
    zip: 259,
  } as const),
  Object.freeze({
    name: "NU6.3",
    height: 3428143,
    branch: "37A5165B",
    date: "2026-07-28",
    zip: 258,
  } as const),
] as const);
export type MainnetUpgrade = (typeof mainnetUpgrades)[number];

export type MainnetComparison = {
  reference: MainnetUpgrade | null;
  comparison: "match" | "mismatch" | "unavailable" | "unlisted";
};

/** Compare a reported mainnet chain-tip branch with the most recent listed activation at
 * that same height. A match does not establish consensus, freshness or wallet support. */
export function assessMainnet(height: number, branch?: string): MainnetComparison {
  if (!Number.isSafeInteger(height) || height < 0 || height > 0xffffffff)
    throw new RangeError("Invalid mainnet height");
  if (branch !== undefined && (typeof branch !== "string" || !/^(?:0x)?[0-9a-f]{8}$/i.test(branch)))
    throw new TypeError("Invalid consensus branch ID");
  const reference = mainnetUpgrades.find((upgrade) => height >= upgrade.height);
  if (!reference) return { reference: null, comparison: "unlisted" };
  if (branch === undefined) return { reference, comparison: "unavailable" };
  const id = branch.slice(-8).toUpperCase();
  return { reference, comparison: id === reference.branch ? "match" : "mismatch" };
}
