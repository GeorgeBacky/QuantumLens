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

export type AnalysisRequest =
  | { type: "previewRace" }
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
async function prepareImage(file: File) {
  if (file.size > 6 * 1024 * 1024 || !["image/png", "image/jpeg"].includes(file.type)) return null;
  const header = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (
    !(header[0] === 137 && header[1] === 80 && header[2] === 78 && header[3] === 71) &&
    !(header[0] === 255 && header[1] === 216 && header[2] === 255)
  )
    return null;
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    if (!width || !height) return null;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height);
  } finally {
    bitmap.close();
  }
}

export type AnalysisResult =
  | { type: "previewRace"; previous: "hidden"; current: "public" }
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
  let closed = false;
  function dispose() {
    closed = true;
    clearTimeout(timeout);
    worker?.terminate();
    if (url) URL.revokeObjectURL(url);
    url = undefined;
  }
  function finish(result: AnalysisResult) {
    if (closed) return;
    dispose();
    done(result);
  }
  const fail = () => finish({ type: "error", reason: "engine" });
  try {
    url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    worker = new Worker(url);
    timeout = setTimeout(fail, 10000);
    worker.onmessage = ({ data }: MessageEvent<AnalysisResult>) => finish(data);
    worker.onerror = fail;
    worker.onmessageerror = fail;
    if (request.type === "qr") {
      prepareImage(request.file)
        .then((image) => {
          if (closed) return;
          if (!image) return fail();
          worker?.postMessage({ type: "qr", image } satisfies WorkerRequest, [image.data.buffer]);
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
            if (!closed)
              worker?.postMessage({ type: "summaryFile", content } satisfies WorkerRequest, [
                content,
              ]);
          })
          .catch(fail);
    } else worker.postMessage(request);
  } catch {
    fail();
  }
  return dispose;
}
