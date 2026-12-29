import {
  assessProposal,
  assessWallet,
  checkReadiness,
  createProposalPreview,
  createWalletPreview,
  inspectPaymentOptions,
  parseWalletSummary,
  simulateMigration,
  simulateTransaction,
  walletSummaryMaxBytes,
} from "@quantumlens/core";
import jsQR from "jsqr";
import type { AnalysisResult, WalletOrderRow, WorkerRequest } from "./analysis";

async function walletOrder(first: 9 | 2): Promise<AnalysisResult> {
  const displayOrder: (9 | 2)[] = first === 9 ? [9, 2] : [2, 9];
  const preview = createWalletPreview();
  await preview.edit()({
    network: "mainnet",
    steps: [
      {
        kind: "payment",
        inputs: ["ironwood"],
        displayOrder,
        payments: [
          { index: 2, pool: "transparent" },
          { index: 9, pool: "ironwood" },
        ],
        change: [],
      },
    ],
  });
  const state = preview.state;
  if (state.kind !== "ready" || state.assessment.recipients.length !== displayOrder.length)
    return { type: "error", reason: "engine" };

  // The SDK has already put recipients in display order. Never sort them by index.
  const rows: WalletOrderRow[] = [];
  for (const [position, index] of displayOrder.entries()) {
    const address = state.assessment.recipients[position]?.address;
    if (address !== "public" && address !== "hidden") return { type: "error", reason: "engine" };
    rows.push({ index, address });
  }
  return { type: "walletOrder", rows };
}

// Fixed examples only. Control reply order with a promise instead of a timer.
async function replayEdits(): Promise<AnalysisResult> {
  let release = () => {};
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  const trace: { previous?: string } = {};
  const preview = createProposalPreview(async (proposal) => {
    const report = assessProposal(proposal);
    if (proposal.recipients[0] === "ironwood") {
      await delayed;
      trace.previous = report.recipients[0]?.amount;
    }
    return report;
  });
  const first = preview.edit()({ inputs: ["ironwood"], recipients: ["ironwood"], change: [] });
  const newer = preview.edit();
  await newer({ inputs: ["ironwood"], recipients: ["transparent"], change: [] });
  const before = preview.state;
  release();
  await first;
  const after = preview.state;
  if (
    trace.previous !== "hidden" ||
    before.kind !== "ready" ||
    after.kind !== "ready" ||
    before.assessment.recipients[0]?.amount !== "public" ||
    after.assessment.recipients[0]?.amount !== "public"
  ) {
    return { type: "error", reason: "engine" };
  }
  return {
    type: "previewRace",
    previous: trace.previous,
    current: after.assessment.recipients[0].amount,
  };
}

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  let result: AnalysisResult;
  try {
    switch (data.type) {
      case "walletOrder":
        result = await walletOrder(data.first);
        break;
      case "previewRace":
        result = await replayEdits();
        break;
      case "poolReview":
      case "summaryFile": {
        const summary =
          data.type === "poolReview"
            ? data.summary
            : data.content.byteLength > walletSummaryMaxBytes
              ? null
              : parseWalletSummary(
                  new TextDecoder("utf-8", { ignoreBOM: true }).decode(data.content),
                );
        result = summary
          ? { type: "review", summary, assessment: assessWallet(summary) }
          : { type: "invalidSummary" };
        break;
      }
      case "proposal":
        result = { type: "assessment", assessment: assessProposal(data.summary) };
        break;
      case "migration":
        result = { type: "migration", result: simulateMigration(data.scenario) };
        break;
      case "wallet":
        result = { type: "checks", issues: checkReadiness(data.checks) };
        break;
      case "qr": {
        const { width, height } = data.image;
        const qr = jsQR(data.image.data, width, height);
        result = { type: "inspection", info: qr ? inspectPaymentOptions(qr.data) : null };
        break;
      }
      case "inspect":
        result = { type: "inspection", info: inspectPaymentOptions(data.address) };
        break;
      case "simulate":
        result = { type: "simulation", report: simulateTransaction(data.scenario) };
        break;
    }
  } catch (error) {
    // Never log, echo or serialize raw errors or inputs across the boundary.
    result = {
      type: "error",
      reason: data.type === "simulate" && error instanceof RangeError ? "amount" : "engine",
    };
  }
  self.postMessage(result);
};
