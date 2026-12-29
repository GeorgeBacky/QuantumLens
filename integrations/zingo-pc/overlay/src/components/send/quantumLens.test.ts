import { parseReview } from "./quantumLens";

const privacy = {
  model: "mainnet-nu8",
  scope: "mainnet",
  status: "modeled",
  sender: "hidden",
  recipients: [{ address: "public", amount: "public" }],
  change: ["hidden"],
  fee: "public",
};
const valid = { fee: 10000, reviewId: "fee-1", privacy };
const read = (edits: object) => parseReview(JSON.stringify({ ...valid, ...edits }), 1);

it("accepts a complete native quote and explicitly unavailable estimates", () => {
  expect(read({})).toEqual(valid);
  expect(read({ privacy: { status: "unavailable", reason: "inactive-upgrade" } })?.privacy.status).toBe("unavailable");
});

it.each([
  { reviewId: "" },
  { reviewId: "id\n" },
  { fee: 0 },
  { fee: 1.9 },
  { fee: Number.MAX_VALUE },
  { diagnosis: "unknown" },
  { privacy: { ...privacy, model: "future" } },
  { privacy: { ...privacy, sender: "yes" } },
  { privacy: { ...privacy, fee: "hidden" } },
  { privacy: { ...privacy, recipients: [{ address: "hidden", amount: "public", memo: "private" }] } },
  { privacy: { ...privacy, change: [null] } },
  { privacy: { status: "unavailable", reason: "anything" } },
])("fails closed on malformed replies %#", (edits) => {
  expect(read(edits)).toBeNull();
});

it("rejects malformed or mismatched responses without copying diagnostics", () => {
  expect(parseReview("malformed", 1)).toBeNull();
  expect(parseReview(JSON.stringify(valid), 2)).toBeNull();
  expect(parseReview(JSON.stringify({ error: "private" }), 1)).toBeNull();
});
