import {
  assessProposal,
  assessWallet,
  checkReadiness,
  inspectPaymentOptions,
  parseWalletSummary,
  simulateMigration,
  simulateTransaction,
  walletSummaryMaxBytes,
} from "@quantumlens/core";
import jsQR from "jsqr";
import type { AnalysisResult, WorkerRequest } from "./analysis";

self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  let result: AnalysisResult;
  try {
    switch (data.type) {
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
    result = { type: "error", reason: error instanceof RangeError ? "amount" : "engine" };
  }
  self.postMessage(result);
};
