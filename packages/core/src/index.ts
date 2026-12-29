import * as z from "zod/mini";
import { assess_json, initSync, inspect_json, simulate_json } from "../generated/quantum_core.js";
import binary from "../generated/quantum_core_bg.wasm";

const endpoint = z.enum(["shielded", "transparent", "pqTransparent"]);
const visibility = z.enum(["public", "hidden", "inferable"]);
const fields = z.strictObject({
  sender: visibility,
  recipient: visibility,
  amount: visibility,
  fee: visibility,
});
const receiver = z.enum(["p2pkh", "p2sh", "sapling", "orchard", "pqP2sh", "unknown"]);
const address = z.strictObject({
  network: z.enum(["mainnet", "testnet", "regtest"]),
  format: z.enum(["transparent", "tex", "sapling", "unified"]),
  receivers: z.array(receiver),
  hasMetadata: z.boolean(),
});
const scenario = z.strictObject({ from: endpoint, to: endpoint, amount: z.optional(z.string()) });
export type Endpoint = z.infer<typeof endpoint>;
export type Scenario = z.infer<typeof scenario>;
export type AddressInfo = z.infer<typeof address>;
export type Visibility = z.infer<typeof visibility>;
export type PrivacyReport = {
  kind: "simulated";
  from: Endpoint;
  to: Endpoint;
  amount: string | null;
  visibility: z.infer<typeof fields>;
};

// Decimal strings preserve zatoshis exactly. Never round a value on behalf of the user.
function normalizeAmount(input: string | undefined): string | null {
  if (input === undefined || input === "") return null;
  if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,8})?$/.test(input)) throw new RangeError("Invalid ZEC amount");
  const [whole = "0", fraction = ""] = input.split(".");
  const units = BigInt(whole) * 100_000_000n + BigInt(fraction.padEnd(8, "0"));
  if (units === 0n || units > 2_100_000_000_000_000n) throw new RangeError("Invalid ZEC amount");
  return input;
}

function initialize() {
  initSync({ module: binary });
}

/** Simulate one payment, as visible to a public blockchain observer. */
export function simulateTransaction(input: Scenario): PrivacyReport {
  const parsed = scenario.safeParse(input);
  if (!parsed.success) throw new TypeError("Invalid payment scenario");
  const { from, to } = parsed.data;
  const amount = normalizeAmount(parsed.data.amount);
  initialize();
  const raw = simulate_json(JSON.stringify({ from, to }));
  if (!raw) throw new Error("Simulation failed");
  return { kind: "simulated", from, to, amount, visibility: fields.parse(JSON.parse(raw)) };
}

/** Decode the address format and receivers only. Unknown or invalid input returns null. */
export function inspectAddress(input: string): AddressInfo | null {
  if (typeof input !== "string" || input.length > 2048) return null;
  initialize();
  const raw = inspect_json(input);
  return raw ? address.parse(JSON.parse(raw)) : null;
}

export type PaymentOption = {
  to: Endpoint;
  restrictedSources: Endpoint[];
  receivers: AddressInfo["receivers"];
  bySource: Record<Endpoint, PrivacyReport["visibility"]>;
};
export type AddressInspection = AddressInfo & {
  limitation: "network" | "metadata" | "unknown" | "tex" | "unsupported" | null;
  options: PaymentOption[];
};

/** Compare hypothetical routes, without choosing a receiver on behalf of a wallet. */
export function inspectPaymentOptions(input: string): AddressInspection | null {
  const info = inspectAddress(input);
  if (!info) return null;
  const limited = (
    limitation: NonNullable<AddressInspection["limitation"]>,
  ): AddressInspection => ({ ...info, limitation, options: [] });
  if (info.network !== "mainnet") return limited("network");
  if (info.format === "tex") return limited("tex");
  if (info.hasMetadata) return limited("metadata");
  if (info.receivers.includes("unknown")) return limited("unknown");
  if (
    info.receivers.includes("pqP2sh") &&
    info.receivers.some((r) => r !== "pqP2sh" && r !== "orchard")
  )
    return limited("unsupported");

  const options: PaymentOption[] = [];
  function add(to: Endpoint, receivers: AddressInfo["receivers"]) {
    if (!receivers.length) return;
    const visibility = (from: Endpoint) => simulateTransaction({ from, to }).visibility;
    options.push({
      to,
      restrictedSources:
        receivers.length === 1 && receivers[0] === "sapling"
          ? ["transparent", "pqTransparent"]
          : [],
      receivers,
      bySource: {
        shielded: visibility("shielded"),
        transparent: visibility("transparent"),
        pqTransparent: visibility("pqTransparent"),
      },
    });
  }
  // Both shielded pools have the same visibility in the same-pool model.
  // A transfer between pools would need a different scenario.
  add(
    "shielded",
    info.receivers.filter((r) => r === "orchard" || r === "sapling"),
  );
  add(
    "pqTransparent",
    info.receivers.filter((r) => r === "pqP2sh"),
  );
  add(
    "transparent",
    info.receivers.filter((r) => r === "p2pkh" || r === "p2sh"),
  );
  return options.length ? { ...info, limitation: null, options } : limited("unsupported");
}

const pool = z.enum([
  "ironwood",
  "sapling",
  "orchard",
  "transparent",
  "pqTransparent",
  "shielded",
  "unknown",
]);
const list = z.array(pool).check(z.minLength(1), z.maxLength(64));
const proposal = z.strictObject({
  inputs: list,
  recipients: list,
  change: z.array(pool).check(z.maxLength(64)),
});
const exposure = z.enum(["public", "hidden", "inferable", "unknown"]);
const assessment = z.strictObject({
  status: z.enum(["modeled", "partial", "restricted"]),
  sender: exposure,
  recipients: z.array(
    z.strictObject({
      address: exposure,
      amount: exposure,
      reason: z.enum([
        "transparentOutput",
        "poolTransfer",
        "samePool",
        "shielding",
        "complex",
        "incomplete",
        "restricted",
      ]),
    }),
  ),
  change: z.array(exposure),
  fee: z.literal("public"),
});
export type Pool = z.infer<typeof pool>;
export type Proposal = z.infer<typeof proposal>;
export type Assessment = z.infer<typeof assessment>;

/** One mainnet transaction. Classes only. No raw wallet data or amounts. */
export function assessProposal(input: Proposal): Assessment {
  const parsed = proposal.safeParse(input);
  if (!parsed.success) throw new TypeError("Invalid proposal summary");
  initialize();
  const raw = assess_json(JSON.stringify(parsed.data));
  if (!raw) throw new Error("Assessment failed");
  return assessment.parse(JSON.parse(raw));
}

const answer = z.nullable(z.boolean());
const wallet = z.strictObject({ synced: answer, nu8: answer, ironwood: answer, pqReceive: answer });
export type WalletChecks = z.infer<typeof wallet>;
export type Check = "sync" | "checkUpgrade" | "checkShielded" | "checkPq";
/** User-reported capabilities. A missing answer never implies support. */
export function checkReadiness(input: WalletChecks): Check[] {
  const parsed = wallet.safeParse(input);
  if (!parsed.success) throw new TypeError("Invalid wallet checks");
  const state = parsed.data;
  if (!state.synced) return ["sync"];
  const checks: Check[] = [];
  if (!state.nu8) checks.push("checkUpgrade");
  if (!state.ironwood) checks.push("checkShielded");
  if (!state.pqReceive) checks.push("checkPq");
  return checks;
}

// A deliberately small interchange format. A null flag means the source has
// no information, even if the wallet has finished syncing.
const summary = z.strictObject({
  schemaVersion: z.literal(1),
  network: z.literal("mainnet"),
  syncComplete: answer,
  pools: z.strictObject({
    transparent: answer,
    sapling: answer,
    orchard: answer,
    ironwood: answer,
    sprout: answer,
  }),
});
export type WalletSummary = z.infer<typeof summary>;
export type WalletPool = keyof WalletSummary["pools"];
export const walletSummaryMaxBytes = 4096;
const routes = ["transparent", "sapling", "orchard", "ironwood"] as const;
export type WalletFinding =
  | "confirmSync"
  | "finishSync"
  | "publicFunds"
  | "saplingLimits"
  | "orchardLimits"
  | "shieldedFunds"
  | "sproutLimits"
  | "missingPools"
  | "noneReported";
export type WalletAssessment = {
  status: "syncRequired" | "partial" | "reviewed";
  unknown: WalletPool[];
  findings: WalletFinding[];
  examples: {
    from: (typeof routes)[number];
    to: "ironwood";
    sender: Assessment["sender"];
    recipient: Assessment["recipients"][number]["address"];
    amount: Assessment["recipients"][number]["amount"];
    fee: Assessment["fee"];
  }[];
};

function checkedWallet(input: WalletSummary): WalletSummary {
  const parsed = summary.safeParse(input);
  if (!parsed.success) throw new TypeError("Invalid wallet summary");
  return parsed.data;
}

/** Call inside a wallet with just the flags. Never supply wallet backups. */
export function encodeWalletSummary(input: WalletSummary): string {
  return JSON.stringify(checkedWallet(input));
}

/** Read the v1 JSON subset. All field names are unique across the document.
 * The format uses only literal ASCII keys and the fixed string "mainnet". */
export function parseWalletSummary(text: string): WalletSummary | null {
  if (
    typeof text !== "string" ||
    text.length > walletSummaryMaxBytes ||
    text.includes("\\") ||
    /[^\p{ASCII}]/u.test(text)
  )
    return null;
  const keys = new Set<string>();
  for (const [, name] of text.matchAll(/"([^"]*)"\s*:/g)) {
    if (!name || keys.has(name)) return null;
    keys.add(name);
  }
  try {
    return checkedWallet(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Review self-reported pool presence. No account lookup or spendability check. */
export function assessWallet(input: WalletSummary): WalletAssessment {
  const { syncComplete, pools } = checkedWallet(input);
  const names: WalletPool[] = [...routes, "sprout"];
  if (syncComplete !== true)
    return {
      status: "syncRequired",
      unknown: names,
      findings: [syncComplete === false ? "finishSync" : "confirmSync"],
      examples: [],
    };
  const unknown = names.filter((name) => pools[name] === null);
  const findings: WalletFinding[] = [];
  if (pools.sprout) findings.push("sproutLimits");
  if (pools.transparent) findings.push("publicFunds");
  if (pools.sapling) findings.push("saplingLimits");
  if (pools.orchard) findings.push("orchardLimits");
  if (pools.ironwood) findings.push("shieldedFunds");
  if (unknown.length) findings.push("missingPools");
  if (!findings.length) findings.push("noneReported");
  const examples: WalletAssessment["examples"] = [];
  for (const from of routes) {
    if (pools[from] !== true) continue;
    const result = assessProposal({ inputs: [from], recipients: ["ironwood"], change: [] });
    const payment = result.recipients[0];
    if (!payment || result.status !== "modeled") continue;
    examples.push({
      from,
      to: "ironwood",
      sender: result.sender,
      recipient: payment.address,
      amount: payment.amount,
      fee: result.fee,
    });
  }
  return { status: unknown.length ? "partial" : "reviewed", unknown, findings, examples };
}
