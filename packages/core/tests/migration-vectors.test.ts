import { type MigrationInput, simulateMigration } from "@quantumlens/core";
import { expect, it } from "vitest";

// Mainnet post-NU8. Each row brackets the assumed ZIP 317 fee by one zatoshi.
it.each([
  [4, "0.00003999", "0.00004", "0.00004001"],
  [6, "0.00005999", "0.00006", "0.00006001"],
  [8, "0.00007999", "0.00008", "0.00008001"],
] as const)(
  "requires a positive credit with %i logical actions",
  (logicalActions, less, fee, more) => {
    const input: MigrationInput = {
      source: "orchard",
      sourceBalance: more,
      ironwoodBalance: "0.99999999",
      amount: more,
      logicalActions,
    };
    for (const amount of [less, fee])
      expect(simulateMigration({ ...input, amount })).toEqual({ kind: "invalid", reason: "fee" });
    expect(simulateMigration(input)).toMatchObject({
      kind: "simulated",
      fee,
      credited: "0.00000001",
      after: { source: "0.00", ironwood: "1.00" },
    });
  },
);

const atCap: MigrationInput = {
  source: "sapling",
  sourceBalance: "12345678.90123456",
  ironwoodBalance: "8654321.09876544",
  amount: "0.99999999",
  logicalActions: 6,
};

it("conserves the 21M supply across a partial debit and a sweep, less exactly two fees", () => {
  const first = simulateMigration(atCap);
  expect(first).toMatchObject({
    kind: "simulated",
    credited: "0.99993999",
    after: { source: "12345677.90123457", ironwood: "8654322.09870543" },
  });
  if (first.kind !== "simulated") throw new Error("Missing first simulation");
  const sweep = simulateMigration({
    source: atCap.source,
    sourceBalance: first.after.source,
    ironwoodBalance: first.after.ironwood,
    amount: first.after.source,
    logicalActions: 8,
  });
  expect(sweep).toMatchObject({
    kind: "simulated",
    credited: "12345677.90115457",
    after: { source: "0.00", ironwood: "20999999.99986" },
  });
});

it("rejects one zatoshi over either limit before subtracting any fee", () => {
  expect(simulateMigration({ ...atCap, ironwoodBalance: "8654321.09876545" })).toEqual({
    kind: "invalid",
    reason: "supply",
  });
  expect(simulateMigration({ ...atCap, amount: "12345678.90123457" })).toEqual({
    kind: "invalid",
    reason: "overBalance",
  });
});
