import assert from "node:assert/strict";
import { reviewPayment } from "@quantumlens/core";

// Fixed examples only. Never log real payment details, reports or warnings.
for (const [source, destination, expected] of [
  ["ironwood", "ironwood", "samePool"],
  ["sapling", "ironwood", "poolTransfer"],
  ["ironwood", "transparent", "publicRecipient"],
  ["unknown", "ironwood", "partialReview"],
  ["ironwood", "sapling", "restrictedPlan"],
]) {
  const { assessment, notices } = reviewPayment({
    inputs: [source],
    recipients: [destination],
    change: [],
  });
  assert.equal(notices[0].code, expected);
  if (assessment.status === "restricted") assert.equal(notices.length, 1);
  console.log(`\n${source} → ${destination} (${assessment.status})`);
  for (const notice of notices) {
    const target = notice.scope === "transaction" ? "Payment" : `Recipient ${notice.index + 1}`;
    console.log(`  ${target} · ${notice.message}`);
  }
}
