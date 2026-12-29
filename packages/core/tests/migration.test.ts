import * as sdk from "@quantumlens/core";
import { expect, it } from "vitest";

const sample: sdk.MigrationInput = {
  source: "sapling",
  sourceBalance: "1",
  ironwoodBalance: "1.50000000",
  amount: "1.00",
  logicalActions: 4,
};

it("deducts the fee once from a full Sapling debit and reports the cross-pool exposure", () => {
  expect(sdk).toHaveProperty("simulateMigration");
  expect(sdk.simulateMigration(sample)).toStrictEqual({
    kind: "simulated",
    source: "sapling",
    destination: "ironwood",
    before: { source: "1.00", ironwood: "1.50" },
    after: { source: "0.00", ironwood: "2.49996" },
    amount: "1.00",
    logicalActions: 4,
    fee: "0.00004",
    credited: "0.99996",
    visibility: { sender: "hidden", recipient: "hidden", amount: "inferable", fee: "public" },
  });
});

it("keeps older Orchard change at the source without hiding the Ironwood amount", () => {
  const result = sdk.simulateMigration({
    ...sample,
    source: "orchard",
    amount: "0.75000000",
    logicalActions: 6,
  });
  expect(result).toMatchObject({
    kind: "simulated",
    source: "orchard",
    amount: "0.75",
    after: { source: "0.25", ironwood: "2.24994" },
    credited: "0.74994",
    fee: "0.00006",
    visibility: { sender: "hidden", recipient: "hidden", amount: "inferable", fee: "public" },
  });
});

it.each([
  ["sourceBalance", "0"],
  ["sourceBalance", "0001"],
  ["ironwoodBalance", "-1"],
  ["ironwoodBalance", "0.000000001"],
  ["amount", ""],
  ["amount", "0.00000000"],
  ["amount", "1e-4"],
  ["amount", "0,125"],
  ["amount", ".5"],
  ["amount", "1."],
  ["amount", " 1"],
  ["amount", "1\n"],
  ["amount", "sensitive-sample"],
] as const)("rejects an invalid %s decimal (%#) without echoing it", (field, value) => {
  expect(sdk.simulateMigration({ ...sample, [field]: value })).toStrictEqual({
    kind: "invalid",
    reason: field,
  });
});

it.each([
  [{ amount: "1.00000001" }, "overBalance"],
  [{ amount: "0.00008", logicalActions: 8 }, "fee"],
  [{ ironwoodBalance: "21000000" }, "supply"],
] as const)("rejects inconsistent balances or debits with reason %s → %s", (patch, reason) => {
  expect(sdk.simulateMigration({ ...sample, ...patch })).toStrictEqual({ kind: "invalid", reason });
});

it("rejects unexpected fields and types without returning a partial simulation", () => {
  for (const bad of [
    null,
    [],
    {},
    { ...sample, source: "ironwood" },
    { ...sample, source: "transparent" },
    { ...sample, amount: 1 },
    { ...sample, sourceBalance: null },
    { ...sample, ironwoodBalance: undefined },
    { ...sample, logicalActions: "4" },
    { ...sample, logicalActions: 5 },
    { ...sample, destination: "ironwood" },
    { ...sample, address: "sensitive-sample" },
    { ...sample, [Symbol("secret")]: true },
    Object.defineProperty({ ...sample }, "memo", { value: "sensitive-sample" }),
    Object.defineProperty({ ...sample }, "amount", {
      get() {
        throw new Error("sensitive-sample");
      },
    }),
  ]) {
    expect(sdk.simulateMigration(bad as sdk.MigrationInput)).toStrictEqual({
      kind: "invalid",
      reason: "input",
    });
  }
});
