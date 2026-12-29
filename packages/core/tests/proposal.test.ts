import { expect, it } from "vitest";
import * as sdk from "../dist/index.js";

const check = (input: unknown) => {
  expect(sdk).toHaveProperty("assessProposal");
  return sdk.assessProposal(input as sdk.Proposal);
};
const one = { inputs: ["ironwood"], recipients: ["ironwood"], change: [] };
it.each([
  ["ironwood", "ironwood", "hidden", "samePool"],
  ["sapling", "ironwood", "inferable", "poolTransfer"],
  ["orchard", "ironwood", "inferable", "poolTransfer"],
  ["transparent", "ironwood", "inferable", "shielding"],
  ["unknown", "ironwood", "unknown", "incomplete"],
  ["shielded", "ironwood", "unknown", "incomplete"],
  ["ironwood", "unknown", "unknown", "incomplete"],
  ["ironwood", "pqTransparent", "public", "transparentOutput"],
] as const)("checks %s to %s", (source, destination, amount, reason) => {
  const result = check({ ...one, inputs: [source], recipients: [destination] });
  expect(result.recipients).toEqual([
    {
      address:
        destination === "pqTransparent"
          ? "public"
          : destination === "unknown"
            ? "unknown"
            : "hidden",
      amount,
      reason,
    },
  ]);
  expect(result.fee).toBe("public");
});
it("models mixed inputs, change and each recipient without assuming a split", () => {
  expect(
    check({
      inputs: ["sapling", "transparent"],
      recipients: ["ironwood", "transparent"],
      change: ["transparent"],
    }),
  ).toMatchObject({
    sender: "public",
    change: ["public"],
    recipients: [
      { address: "hidden", amount: "unknown" },
      { address: "public", amount: "public" },
    ],
  });
  expect(check({ ...one, change: ["unknown"] }).recipients[0]?.amount).toBe("unknown");
  expect(
    check({ ...one, recipients: ["ironwood", "ironwood"] }).recipients.map((x) => x.amount),
  ).toEqual(["hidden", "hidden"]);
  expect(
    check({ ...one, inputs: ["sapling"], recipients: ["ironwood", "ironwood"] }).recipients[0]
      ?.amount,
  ).toBe("unknown");
});
it("flags restricted mainnet pools, including change", () => {
  for (const patch of [
    { recipients: ["orchard"] },
    { recipients: ["sapling"] },
    { change: ["sapling"] },
    { change: ["orchard"] },
  ])
    expect(check({ ...one, ...patch }).status).toBe("restricted");
  expect(check({ ...one, inputs: ["sapling"], recipients: ["sapling"] }).status).toBe("modeled");
  expect(check({ ...one, inputs: ["shielded"], recipients: ["sapling"] }).status).toBe("partial");
});
it("refuses empty, oversize or sensitive inputs without echoing any content", () => {
  for (const patch of [
    { inputs: [] },
    { recipients: [] },
    { change: Array(65).fill("unknown") },
    { address: "secret" },
    { inputs: ["secret"] },
    { steps: 2 },
    { change: undefined },
  ])
    expect(() => check({ ...one, ...patch })).toThrow(/^Invalid proposal summary$/);
});
it("rules out transparent funding for a Sapling-only receiver", () => {
  const option = sdk.inspectPaymentOptions(
    "zs1z7rejlpsa98s2rrrfkwmaxu53e4ue0ulcrw0h4x5g8jl04tak0d3mm47vdtahatqrlkngh9slya",
  )?.options[0];
  expect(option?.restrictedSources).toEqual(["transparent", "pqTransparent"]);
});
it("never declares readiness with an unsynced or unknown wallet", () => {
  expect(sdk).toHaveProperty("checkReadiness");
  expect(sdk.checkReadiness({ synced: false, nu8: true, ironwood: true, pqReceive: true })).toEqual(
    ["sync"],
  );
  expect(sdk.checkReadiness({ synced: true, nu8: null, ironwood: false, pqReceive: null })).toEqual(
    ["checkUpgrade", "checkShielded", "checkPq"],
  );
  expect(sdk.checkReadiness({ synced: true, nu8: true, ironwood: true, pqReceive: false })).toEqual(
    ["checkPq"],
  );
});
