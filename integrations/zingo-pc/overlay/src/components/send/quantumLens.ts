type Exposure = "hidden" | "public" | "inferable" | "unknown";

export type PrivacyReview =
  | { status: "unavailable"; reason: string }
  | {
      status: "modeled" | "partial" | "restricted";
      model: "mainnet-nu8";
      scope: "mainnet" | "regtest-simulation";
      sender: Exposure;
      recipients: { address: Exposure; amount: Exposure }[];
      change: Exposure[];
      fee: Exposure;
    };
export type WalletReview = { fee: number; reviewId: string; privacy: PrivacyReview };

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(value, key))
  );
}

const exposure = (x: unknown) => x === "hidden" || x === "public" || x === "unknown" || x === "inferable";

function assessment(report: unknown, count: number): report is PrivacyReview {
  if (fields(report, ["status", "reason"])) {
    return (
      report.status === "unavailable" &&
      typeof report.reason === "string" &&
      ["size-limit", "unsupported-plan", "unsupported-network", "inactive-upgrade", "invalid-summary"].includes(
        report.reason,
      )
    );
  }
  return (
    fields(report, ["model", "scope", "status", "sender", "recipients", "change", "fee"]) &&
    report.model === "mainnet-nu8" &&
    (report.scope === "mainnet" || report.scope === "regtest-simulation") &&
    (report.status === "modeled" || report.status === "partial" || report.status === "restricted") &&
    exposure(report.sender) &&
    report.fee === "public" &&
    Array.isArray(report.recipients) &&
    report.recipients.length === count &&
    count <= 64 &&
    report.recipients.every(
      (row) => fields(row, ["address", "amount"]) && exposure(row.address) && exposure(row.amount),
    ) &&
    Array.isArray(report.change) &&
    report.change.length <= 64 &&
    report.change.every(exposure)
  );
}

// Accept only the public fields of this SDK version. Never echo native diagnostics.
export function parseReview(raw: string, count: number): WalletReview | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (
      count > 0 &&
      fields(value, ["reviewId", "fee", "privacy"]) &&
      typeof value.reviewId === "string" &&
      /^[a-zA-Z0-9-]{1,128}$/.test(value.reviewId) &&
      typeof value.fee === "number" &&
      Number.isSafeInteger(value.fee) &&
      value.fee > 0 &&
      assessment(value.privacy, count)
    ) {
      return { reviewId: value.reviewId, fee: value.fee, privacy: value.privacy };
    }
  } catch {
    return null;
  }
  return null;
}
