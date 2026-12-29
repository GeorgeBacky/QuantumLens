import { describe, expect, it } from "vitest";
import { inspectAddress, inspectPaymentOptions, simulateTransaction } from "../dist/index.js";

const shielded = { from: "shielded", to: "shielded" } as const;
describe("privacy simulation", () => {
  it.each([
    ["shielded", "shielded", "hidden", "hidden", "hidden"],
    ["transparent", "shielded", "public", "hidden", "inferable"],
    ["shielded", "transparent", "hidden", "public", "public"],
    ["transparent", "transparent", "public", "public", "public"],
    ["shielded", "pqTransparent", "hidden", "public", "public"],
    ["pqTransparent", "shielded", "public", "hidden", "inferable"],
    ["pqTransparent", "transparent", "public", "public", "public"],
    ["transparent", "pqTransparent", "public", "public", "public"],
    ["pqTransparent", "pqTransparent", "public", "public", "public"],
  ] as const)("models %s to %s", (from, to, sender, recipient, amount) => {
    expect(simulateTransaction({ from, to }).visibility).toEqual({
      sender,
      recipient,
      amount,
      fee: "public",
    });
  });
  it.each(["0", "0.0", "-1", "1e-8", "0.000000001", "21.5.0", "21000000.00000001", " 1", "NaN"])(
    "rejects %s",
    (amount) => {
      expect(() => simulateTransaction({ ...shielded, amount })).toThrow(RangeError);
    },
  );
  it.each(["0.00000001", "21000000.00000000", "1.20"])("preserves %s", (amount) => {
    expect(simulateTransaction({ ...shielded, amount }).amount).toBe(amount);
  });
  it("supports omission and rejects surplus fields", () => {
    expect(simulateTransaction(shielded).amount).toBeNull();
    expect(() =>
      simulateTransaction({ ...shielded, unexpected: "a secret" } as typeof shielded),
    ).toThrow("Invalid payment scenario");
  });
});

describe("Zcash address inspection", () => {
  const unified =
    "u1pg2aaph7jp8rpf6yhsza25722sg5fcn3vaca6ze27hqjw7jvvhhuxkpcg0ge9xh6drsgdkda8qjq5chpehkcpxf87rnjryjqwymdheptpvnljqqrjqzjwkc2ma6hcq666kgwfytxwac8eyex6ndgr6ezte66706e3vaqrd25dzvzkc69kw0jgywtd0cmq52q5lkw6uh7hyvzjse8ksx";
  // Published zcash_address test vectors.
  it("extracts capabilities without echoing the input", () => {
    const input = "t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs";
    expect(inspectAddress(input)).toEqual({
      format: "transparent",
      network: "mainnet",
      receivers: ["p2pkh"],
      hasMetadata: false,
    });
    expect(inspectAddress(`${input.slice(0, -1)}z`)).toBeNull();
  });
  it("decodes a multi-receiver Unified Address", () => {
    const info = inspectAddress(unified);
    expect(info?.format).toBe("unified");
    expect(info?.receivers).toEqual(expect.arrayContaining(["orchard", "sapling"]));
  });
  it("groups same-pool cases, using the transaction model for every source", () => {
    const inspection = inspectPaymentOptions(unified);
    expect(inspection?.options.map(({ to, receivers }) => [to, receivers])).toEqual([
      ["shielded", ["orchard", "sapling"]],
      ["transparent", ["p2pkh"]],
    ]);
    expect(JSON.stringify(inspection)).not.toContain(unified);
    for (const option of inspection?.options ?? []) {
      for (const from of ["shielded", "transparent", "pqTransparent"] as const) {
        expect(option.bySource[from]).toEqual(
          simulateTransaction({ from, to: option.to }).visibility,
        );
      }
    }
  });
  it.each([
    [
      "zs1z7rejlpsa98s2rrrfkwmaxu53e4ue0ulcrw0h4x5g8jl04tak0d3mm47vdtahatqrlkngh9slya",
      "sapling",
      "shielded",
    ],
    [
      "u1ddnjsdcpm36r6aq79n3s68shjweksnmwtdltrh046s8m6xcws9ygyawalxx8n6hg6vegk0wh8zjnafxgh6msppjsljvyt0ynece3lvm0",
      "orchard",
      "shielded",
    ],
    ["t3JZcvsuaXE6ygokL4XUiZSTrQBUoPYFnXJ", "p2sh", "transparent"],
    ["t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs", "p2pkh", "transparent"],
  ])("returns one route for a single receiver (%s)", (input, receiver, to) => {
    const inspection = inspectPaymentOptions(input);
    expect(inspection?.options).toMatchObject([{ to, receivers: [receiver] }]);
    expect(inspection?.limitation).toBeNull();
  });
  it.each([
    ["network", "tm9iMLAuYMzJ6jtFLcA7rzUmfreGuKvr7Ma"],
    ["tex", "tex1s2rt77ggv6q989lr49rkgzmh5slsksa9khdgte"],
    [
      "unknown",
      "u1sem2gcey0emntrvxyjv8hyhq0w5fr4sxaj3cppgrfqgg6laydh8m78gy2cw2p54zzak3alnnsx4xjuhazpkrfcd90wl0c7ldj6y095hh5j6j2evry9vg5jqp4dyqpwqeryu7pes4sxyyyqwn6egs5daxk4473v9xpgzrwv5n0tvs93nlj4xpphq4vs2w8um9ph7zkte08t7fa509mnrt9apuhr22xq34mp2svjnq6rvfn0hg6lkehxtlj39vgjxjlkjfhx8rw2f02ckq8k5szcxsnhkgr2cqlmf2udl2gqdqr5t6",
    ],
  ])("explains the %s limit without offering a misleading simulation", (limitation, input) => {
    expect(inspectPaymentOptions(input)).toMatchObject({ limitation, options: [] });
  });
  it.each(["", "unrecognized address", "u".repeat(2049)])("rejects invalid input", (input) => {
    expect(inspectAddress(input)).toBeNull();
    expect(inspectPaymentOptions(input)).toBeNull();
  });
});
