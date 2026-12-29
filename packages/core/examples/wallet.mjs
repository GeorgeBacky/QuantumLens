import { assessProposal } from "@quantumlens/core";

// Synthetic wallet updates. In a real wallet, discard the last review as soon
// as its proposal changes. Never send the transaction or user data to the app.
const revisions = [
  { from: "ironwood", to: "ironwood" },
  { from: "sapling", to: "ironwood" },
  { from: "ironwood", to: "transparent" },
  { from: "unknown", to: "ironwood" },
];
function review({ from, to }) {
  const result = assessProposal({ inputs: [from], recipients: [to], change: [] });
  return result.status === "restricted" ? "restricted" : result.recipients[0].amount;
}
console.log(JSON.stringify(revisions.map(review)));
