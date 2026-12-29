import type {
  AddressInspection,
  Assessment,
  Check,
  MigrationInput,
  MigrationResult,
  PrivacyReport,
  Proposal,
  Scenario,
  WalletAssessment,
  WalletChecks,
  WalletSummary,
} from "@quantumlens/core";
import { maxBytes } from "@/generated/wallet-example";
import { source } from "@/generated/worker";
import { prepareImage } from "./qr-image";

export type AnalysisRequest =
  | { type: "previewRace" }
  | { type: "walletOrder"; first: 9 | 2 }
  | { type: "qr"; file: File }
  | { type: "proposal"; summary: Proposal }
  | { type: "migration"; scenario: MigrationInput }
  | { type: "wallet"; checks: WalletChecks }
  | { type: "poolReview"; summary: WalletSummary }
  | { type: "summaryFile"; content: Blob }
  | { type: "inspect"; address: string }
  | { type: "simulate"; scenario: Scenario };
export type WorkerRequest =
  | Exclude<AnalysisRequest, { type: "qr" | "summaryFile" }>
  | { type: "qr"; image: ImageData }
  | { type: "summaryFile"; content: ArrayBuffer };

export type WalletOrderRow = { index: 9 | 2; address: "hidden" | "public" };

export type AnalysisResult =
  | { type: "previewRace"; previous: "hidden"; current: "public" }
  | { type: "walletOrder"; rows: WalletOrderRow[] }
  | { type: "assessment"; assessment: Assessment }
  | { type: "migration"; result: MigrationResult }
  | { type: "checks"; issues: Check[] }
  | { type: "review"; summary: WalletSummary; assessment: WalletAssessment }
  | { type: "inspection"; info: AddressInspection | null }
  | { type: "simulation"; report: PrivacyReport }
  | { type: "invalidSummary" }
  | { type: "error"; reason: "amount" | "engine" };

// Workers are single use. Terminate on completion, cancellation or error.
export function analyze(request: AnalysisRequest, done: (result: AnalysisResult) => void) {
  let worker: Worker | undefined;
  let url: string | undefined;
  let timeout: ReturnType<typeof setTimeout>;
  let callback: typeof done | undefined = done;
  function dispose() {
    if (!callback) return;
    callback = undefined;
    clearTimeout(timeout);
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
      worker = undefined;
    }
    if (url) URL.revokeObjectURL(url);
    url = undefined;
  }
  function finish(result: AnalysisResult) {
    const notify = callback;
    dispose();
    notify?.(result);
  }
  const fail = () => finish({ type: "error", reason: "engine" });
  // File validation and cancellation both precede worker creation.
  function send(data: WorkerRequest, transfer: Transferable[] = []) {
    if (!callback) return;
    url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    worker = new Worker(url);
    worker.onmessage = ({ data }: MessageEvent<AnalysisResult>) => finish(data);
    worker.onerror = (event) => {
      event.preventDefault();
      fail();
    };
    worker.onmessageerror = fail;
    worker.postMessage(data, transfer);
  }
  try {
    timeout = setTimeout(fail, 10000);
    if (request.type === "qr") {
      prepareImage(request.file, () => !callback)
        .then((image) => {
          if (!image) return fail();
          send({ type: "qr", image }, [image.data.buffer]);
        })
        .catch(fail);
    } else if (request.type === "summaryFile") {
      // Some file:// contexts cannot open Blob handles in a worker. Transfer
      // only bounded bytes, leaving all text decoding and parsing in the worker.
      if (request.content.size > maxBytes) finish({ type: "invalidSummary" });
      else
        request.content
          .arrayBuffer()
          .then((content) => {
            if (content.byteLength > maxBytes) return finish({ type: "invalidSummary" });
            send({ type: "summaryFile", content }, [content]);
          })
          .catch(fail);
    } else send(request);
  } catch {
    fail();
  }
  return dispose;
}
