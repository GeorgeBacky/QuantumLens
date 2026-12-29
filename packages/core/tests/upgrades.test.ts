import { assessMainnet, mainnetUpgrades } from "@quantumlens/core/upgrades";
import { expect, it } from "vitest";

it.each([
  [3428143, "NU6.3", "37a5165b"],
  [3543405, "NU7", "77190ad9"],
  [3685000, "NU8", "42e13092"],
] as const)("checks both sides of the activation at %i", (height, name, branch) => {
  expect(assessMainnet(height - 1, branch).reference?.name).not.toBe(name);
  expect(assessMainnet(height, branch)).toMatchObject({
    reference: { name, height },
    comparison: "match",
  });
  expect(assessMainnet(height + 1, `0x${branch.toUpperCase()}`).comparison).toBe("match");
});
it("distinguishes unreviewed heights, missing branches and actual conflicts", () => {
  expect(assessMainnet(1, "42E13092")).toEqual({ reference: null, comparison: "unlisted" });
  expect(assessMainnet(3685001).comparison).toBe("unavailable");
  expect(assessMainnet(3685001, "77190ad9").comparison).toBe("mismatch");
  expect(assessMainnet(5000000, "00000000").comparison).toBe("mismatch");
  expect(Object.isFrozen(mainnetUpgrades)).toBe(true);
  expect(mainnetUpgrades.every(Object.isFrozen)).toBe(true);
});
it("rejects malformed or out-of-range values", () => {
  for (const height of [-1, Number.NaN, 1.2, 4294967296])
    expect(() => assessMainnet(height)).toThrow();
  for (const branch of ["42e130921", " 42e13092", "unknown", "<script>", "0000000g", ""])
    expect(() => assessMainnet(3725001, branch)).toThrow();
});
