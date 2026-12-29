import * as z from "zod/mini";
import {
  assess_json,
  explain_json,
  initSync,
  inspect_json,
  recommend_json,
  simulate_json,
} from "../generated/quantum_core.js";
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

const zatoshisPerZec = 100_000_000n;
const maxSupply = 21_000_000n * zatoshisPerZec;

// Decimal strings preserve zatoshis exactly. Never round a value on behalf of the user.
function parseZatoshis(input: string): bigint | null {
  if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,8})?$/.test(input)) return null;
  const [whole = "0", fraction = ""] = input.split(".");
  return BigInt(whole) * zatoshisPerZec + BigInt(fraction.padEnd(8, "0"));
}

function formatZec(units: bigint): string {
  const fraction = (units % zatoshisPerZec).toString().padStart(8, "0").replace(/0+$/, "");
  return `${units / zatoshisPerZec}.${fraction.padEnd(2, "0")}`;
}

function normalizeAmount(input: string | undefined): string | null {
  if (input === undefined || input === "") return null;
  const units = parseZatoshis(input);
  if (!units || units > maxSupply) throw new RangeError("Invalid ZEC amount");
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
const maxClasses = 64;
const list = z.array(pool).check(z.minLength(1), z.maxLength(maxClasses));
const proposal = z.strictObject({
  inputs: list,
  recipients: list,
  change: z.array(pool).check(z.maxLength(maxClasses)),
});
const addressExposure = z.enum(["public", "hidden", "unknown"]);
const recipientExposure = z.strictObject({
  address: addressExposure,
  amount: z.enum(["public", "hidden", "inferable", "unknown"]),
  reason: z.enum([
    "transparentOutput",
    "poolTransfer",
    "samePool",
    "shielding",
    "complex",
    "incomplete",
    "restricted",
  ]),
});
const assessment = z.strictObject({
  status: z.enum(["modeled", "partial", "restricted"]),
  sender: addressExposure,
  recipients: z.array(recipientExposure),
  change: z.array(addressExposure),
  fee: z.literal("public"),
});
export type Pool = z.infer<typeof pool>;
export type Proposal = z.infer<typeof proposal>;
export type Assessment = z.infer<typeof assessment>;

const rowIndex = z.int().check(z.gte(0), z.lt(maxClasses));
const notices = z.array(
  z.discriminatedUnion("scope", [
    z.strictObject({
      scope: z.literal("transaction"),
      code: z.enum([
        "restrictedPlan",
        "partialReview",
        "publicSender",
        "unknownSender",
        "publicFee",
      ]),
      message: z.string(),
    }),
    z.strictObject({
      scope: z.literal("recipient"),
      index: rowIndex,
      code: z.enum([
        "publicRecipient",
        "unknownRecipient",
        "poolTransfer",
        "shielding",
        "samePool",
        "unknownAmount",
      ]),
      message: z.string(),
    }),
    z.strictObject({
      scope: z.literal("change"),
      index: rowIndex,
      code: z.enum(["publicChange", "unknownChange"]),
      message: z.string(),
    }),
  ]),
);

/** Match by code for localization. Row indices are zero-based and local to each list. */
export type PrivacyNotice = z.infer<typeof notices>[number];
export type PaymentReview = { assessment: Assessment; notices: PrivacyNotice[] };

/** One mainnet transaction. Classes only. No raw wallet data or amounts. */
export function assessProposal(input: Proposal): Assessment {
  let summary: Proposal | null;
  try {
    summary = previewInput(input);
  } catch {
    summary = null;
  }
  if (!summary) throw new TypeError("Invalid proposal summary");
  initialize();
  const raw = assess_json(JSON.stringify(summary));
  if (!raw) throw new Error("Assessment failed");
  return assessment.parse(JSON.parse(raw));
}

/** Explain the current result from a trusted SDK engine. Never reuse a previous draft. */
export function explainAssessment(input: Assessment): PrivacyNotice[] {
  let report: Assessment | null;
  try {
    report = checkedAssessment(input);
  } catch {
    report = null;
  }
  if (!report) throw new TypeError("Invalid assessment");
  initialize();
  const raw = explain_json(JSON.stringify(report));
  if (!raw) throw new TypeError("Invalid assessment");
  return notices.parse(JSON.parse(raw));
}

/** Assess one proposal and include English notices for the wallet confirmation screen. */
export function reviewPayment(input: Proposal): PaymentReview {
  const assessment = assessProposal(input);
  return { assessment, notices: explainAssessment(assessment) };
}

const maxCandidates = 8;
const candidateIndex = z.int().check(z.gte(0), z.lt(maxCandidates));
const advantage = z.discriminatedUnion("field", [
  z.strictObject({ field: z.enum(["sender", "publicChange"]) }),
  z.strictObject({ field: z.enum(["recipientAddress", "recipientAmount"]), index: rowIndex }),
]);
const comparison = z.strictObject({
  left: candidateIndex,
  right: candidateIndex,
  leftAdvantages: z.array(advantage),
  rightAdvantages: z.array(advantage),
});
const recommendationFields = {
  assessments: z.array(assessment).check(z.minLength(2), z.maxLength(maxCandidates)),
  comparisons: z.array(comparison),
  shortlist: z.array(candidateIndex),
  message: z.string(),
};
const recommendation = z.discriminatedUnion("decision", [
  z.strictObject({
    ...recommendationFields,
    decision: z.literal("recommended"),
    recommendedIndex: candidateIndex,
  }),
  z.strictObject({
    ...recommendationFields,
    decision: z.enum(["tie", "tradeoff", "incomplete", "insufficient"]),
    recommendedIndex: z.null(),
  }),
]);

export type PaymentCandidate = { readonly [K in keyof Proposal]: readonly Pool[] };
export type PrivacyAdvantage = z.infer<typeof advantage>;
export type PrivacyComparison = z.infer<typeof comparison>;
export type PrivacyRecommendation = z.infer<typeof recommendation>;

function candidateList(input: readonly unknown[]) {
  return (
    Array.isArray(input) && input.length >= 2 && input.length <= maxCandidates && denseList(input)
  );
}

// Only copied pool classes cross the WASM boundary, never wallet row identifiers.
function compareProposals(plans: Proposal[]): PrivacyRecommendation {
  initialize();
  const raw = recommend_json(JSON.stringify(plans));
  if (!raw) throw new Error("Comparison failed");
  return recommendation.parse(JSON.parse(raw));
}

/**
 * Compare 2–8 proposals for the same payment. The wallet verifies amounts and
 * recipient identity in display order. Indices always refer to the original list.
 */
export function recommendPayment(candidates: readonly PaymentCandidate[]): PrivacyRecommendation {
  const plans: Proposal[] = [];
  try {
    if (!candidateList(candidates)) throw new TypeError();
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      const plan = candidate && previewInput(candidate);
      if (!plan || (plans[0] && plans[0].recipients.length !== plan.recipients.length))
        throw new TypeError();
      plans.push(plan);
    }
  } catch {
    throw new TypeError("Invalid payment candidates");
  }
  return compareProposals(plans);
}

export type ProposalPreviewState =
  | { kind: "idle" | "editing" | "pending" }
  | { kind: "ready"; assessment: Assessment }
  | { kind: "error"; reason: "input" | "engine" };

type DraftPreview<Input, State> = {
  /** A snapshot. Read it again after every edit or completion. */
  readonly state: State;
  /** Invalidate first, before building the new summary. The returned function is single use. */
  edit(): (summary: Input) => Promise<void>;
  clear(): void;
};

export type ProposalPreview = DraftPreview<Proposal, ProposalPreviewState>;

/** Payment indices are local positions in this draft, never wallet or transaction identifiers. */
export type WalletPlan = {
  network: "mainnet";
  steps: readonly (
    | { kind: "linked" | "internal" }
    | {
        kind: "payment";
        inputs: readonly Pool[];
        displayOrder: readonly number[];
        payments: readonly { index: number; pool: Pool }[];
        change: readonly { pool: Pool; ephemeral: boolean }[];
      }
  )[];
};
type Unsupported = {
  kind: "unsupported";
  reason: "multiStep" | "linked" | "internal" | "ephemeral";
};
export type WalletPreviewState = ProposalPreviewState | Unsupported;
export type WalletPreview = DraftPreview<WalletPlan, WalletPreviewState>;

// An adapter should only receive plain pool lists. Check non-enumerable and symbol
// keys, array properties, holes and accessors before schema validation and copying.
function exactFields(value: object, shape: object) {
  const keys = Object.keys(shape);
  return (
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => Object.getOwnPropertyDescriptor(value, key)?.value !== undefined)
  );
}

function denseList(values: readonly unknown[]) {
  if (!Array.isArray(values) || values.length > maxClasses) return false;
  if (Reflect.ownKeys(values).length !== values.length + 1) return false;
  for (let i = 0; i < values.length; i++) {
    if (Object.getOwnPropertyDescriptor(values, i)?.value === undefined) return false;
  }
  return true;
}

function previewInput(input: PaymentCandidate): Proposal | null {
  if (
    !exactFields(input, proposal.shape) ||
    !denseList(input.inputs) ||
    !denseList(input.recipients) ||
    !denseList(input.change)
  )
    return null;
  const parsed = proposal.safeParse(input);
  return parsed.success ? parsed.data : null;
}

function checkedAssessment(reply: Assessment): Assessment | null {
  if (
    !exactFields(reply, assessment.shape) ||
    !denseList(reply.recipients) ||
    !reply.recipients.length ||
    !denseList(reply.change) ||
    !reply.recipients.every((item) => exactFields(item, recipientExposure.shape))
  )
    return null;
  const parsed = assessment.safeParse(reply);
  return parsed.success ? parsed.data : null;
}

const index = z.int().check(z.gte(0));
const paymentPool = z.strictObject({ index, pool });
const changePool = z.strictObject({ pool, ephemeral: z.boolean() });
const paymentStep = z.strictObject({
  kind: z.literal("payment"),
  inputs: list,
  displayOrder: z.array(index).check(z.minLength(1), z.maxLength(maxClasses)),
  payments: z.array(paymentPool).check(z.minLength(1), z.maxLength(maxClasses)),
  change: z.array(changePool).check(z.maxLength(maxClasses)),
});

// Keep indices and step metadata inside the wallet. Only normalized, ordered pool lists
// reach the engine. A missing payment must never shift another recipient's result.
type OrderedPlan = { displayOrder: number[]; summary: Proposal };
function orderedWalletPlan(input: WalletPlan): OrderedPlan | Unsupported | null {
  if (!exactFields(input, { network: 0, steps: 0 }) || input.network !== "mainnet") return null;
  const steps = input.steps;
  if (!Array.isArray(steps) || !steps.length) return null;
  if (steps.length > 1) return { kind: "unsupported", reason: "multiStep" };
  if (!denseList(steps)) return null;
  const step = input.steps[0];
  if (!step || !Object.getOwnPropertyDescriptor(step, "kind")?.value) return null;
  if (step.kind !== "payment") {
    if (!exactFields(step, { kind: 0 }) || (step.kind !== "linked" && step.kind !== "internal"))
      return null;
    return { kind: "unsupported", reason: step.kind };
  }
  if (
    !exactFields(step, paymentStep.shape) ||
    !denseList(step.inputs) ||
    !denseList(step.displayOrder) ||
    !denseList(step.payments) ||
    !denseList(step.change) ||
    !step.payments.every((item) => exactFields(item, paymentPool.shape)) ||
    !step.change.every((item) => exactFields(item, changePool.shape))
  )
    return null;

  const parsed = paymentStep.safeParse(step);
  if (!parsed.success) return null;
  const { inputs, payments, displayOrder, change } = parsed.data;
  if (displayOrder.length !== payments.length) return null;
  const mapping = new Map(payments.map(({ index, pool }) => [index, pool]));
  if (mapping.size !== payments.length) return null;
  const recipients: Pool[] = [];
  for (const id of displayOrder) {
    const destination = mapping.get(id);
    if (!destination) return null;
    mapping.delete(id);
    recipients.push(destination);
  }
  if (change.some((item) => item.ephemeral)) return { kind: "unsupported", reason: "ephemeral" };
  return { displayOrder, summary: { inputs, recipients, change: change.map((item) => item.pool) } };
}

function walletInput(input: WalletPlan): Proposal | Unsupported | null {
  const plan = orderedWalletPlan(input);
  return plan && "summary" in plan ? plan.summary : plan;
}

export type WalletRecommendation =
  | { kind: "ready"; recommendation: PrivacyRecommendation }
  | { kind: "error"; reason: "input" | "engine" }
  | Unsupported;

/** Match wallet rows locally. Reject the entire set if an option cannot be mapped. */
export function recommendWalletPayment(candidates: readonly WalletPlan[]): WalletRecommendation {
  const invalid = { kind: "error", reason: "input" } as const;
  const plans: Proposal[] = [];
  let order: number[] | undefined;
  try {
    if (!candidateList(candidates)) return invalid;
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      const plan = candidate && orderedWalletPlan(candidate);
      if (!plan) return invalid;
      if ("kind" in plan) return plan;
      order ??= plan.displayOrder;
      if (
        order.length !== plan.displayOrder.length ||
        order.some((id, row) => id !== plan.displayOrder[row])
      )
        return invalid;
      plans.push(plan.summary);
    }
  } catch {
    return invalid;
  }
  try {
    return { kind: "ready", recommendation: compareProposals(plans) };
  } catch {
    return { kind: "error", reason: "engine" };
  }
}

/** One local draft. Supply a trusted worker adapter to run the same assessment asynchronously. */
export function createProposalPreview(
  assess: (summary: Proposal) => Assessment | Promise<Assessment> = assessProposal,
): ProposalPreview {
  return createDraft<Proposal, never>(previewInput, (summary) => assess(summary));
}

/** Review a single independent payment in wallet display order. Stop the worker on abort. */
export function createWalletPreview(
  assess: (
    summary: Proposal,
    signal: AbortSignal,
  ) => Assessment | Promise<Assessment> = assessProposal,
): WalletPreview {
  return createDraft<WalletPlan, Unsupported>(walletInput, (summary, onCancel) => {
    const controller = new AbortController();
    const cancelled = new Promise<null>((resolve) => {
      onCancel(() => {
        resolve(null);
        controller.abort();
      });
    });
    // Terminating a worker can leave its promise unsettled. Release the caller anyway.
    return Promise.race([assess(summary, controller.signal), cancelled]);
  });
}

function createDraft<Input, Skip extends Unsupported>(
  prepare: (input: Input) => Proposal | Skip | null,
  assess: (
    summary: Proposal,
    onCancel: (cancel: () => void) => void,
  ) => Assessment | Promise<Assessment | null>,
): DraftPreview<Input, ProposalPreviewState | Skip> {
  let state: ProposalPreviewState | Skip = { kind: "idle" };
  let cancel: (() => void) | undefined;
  function invalidate(next: ProposalPreviewState) {
    const stop = cancel;
    cancel = undefined;
    state = next;
    // Abort listeners can themselves clear or start another edit.
    stop?.();
  }
  return {
    get state() {
      return structuredClone(state);
    },
    clear() {
      invalidate({ kind: "idle" });
    },
    edit() {
      // State identity, independent of the pool names, binds each review to its edit.
      const editing = { kind: "editing" } as const;
      invalidate(editing);
      return async (input) => {
        if (state !== editing) return;
        const pending = { kind: "pending" } as const;
        state = pending;
        let summary: Proposal | Skip | null;
        try {
          summary = prepare(input);
        } catch {
          summary = null;
        }
        if (state !== pending) return;
        if (!summary) {
          state = { kind: "error", reason: "input" };
          return;
        }
        if ("kind" in summary) {
          state = summary;
          return;
        }
        const recipients = summary.recipients.length;
        const change = summary.change.length;
        try {
          const reply = await assess(summary, (stop) => {
            cancel = stop;
          });
          if (state !== pending) return;
          cancel = undefined;
          const report = reply && checkedAssessment(reply);
          if (
            report &&
            report.recipients.length === recipients &&
            report.change.length === change
          ) {
            if (state === pending) state = { kind: "ready", assessment: report };
            return;
          }
        } catch {
          // Raw engine exceptions and validation details never enter the preview.
        }
        if (state === pending) {
          cancel = undefined;
          state = { kind: "error", reason: "engine" };
        }
      };
    },
  };
}

const migration = z.strictObject({
  source: z.enum(["sapling", "orchard"]),
  sourceBalance: z.string(),
  ironwoodBalance: z.string(),
  amount: z.string(),
  logicalActions: z.literal([4, 6, 8]),
});
export type MigrationInput = z.infer<typeof migration>;
type MigrationBalances = { source: string; ironwood: string };
export type MigrationResult =
  | {
      kind: "invalid";
      reason:
        | "input"
        | "sourceBalance"
        | "ironwoodBalance"
        | "amount"
        | "overBalance"
        | "fee"
        | "supply";
    }
  | {
      kind: "simulated";
      source: MigrationInput["source"];
      destination: "ironwood";
      before: MigrationBalances;
      after: MigrationBalances;
      amount: string;
      logicalActions: MigrationInput["logicalActions"];
      fee: string;
      credited: string;
      visibility: { sender: "hidden"; recipient: "hidden"; amount: "inferable"; fee: "public" };
    };

function readMigration(input: MigrationInput): MigrationInput | null {
  try {
    // Reject hidden or symbol fields as well as enumerable extras.
    const keys = Object.keys(migration.shape);
    if (
      Reflect.ownKeys(input).length !== keys.length ||
      !keys.every((k) => Object.hasOwn(input, k))
    )
      return null;
    const parsed = migration.safeParse(input);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Model one shielded self-transfer to Ironwood. The gross debit includes the estimated fee. */
export function simulateMigration(input: MigrationInput): MigrationResult {
  const data = readMigration(input);
  if (!data) return { kind: "invalid", reason: "input" };
  const { source, logicalActions } = data;
  const balance = parseZatoshis(data.sourceBalance);
  const ironwood = parseZatoshis(data.ironwoodBalance);
  const amount = parseZatoshis(data.amount);
  if (!balance) return { kind: "invalid", reason: "sourceBalance" };
  if (ironwood === null) return { kind: "invalid", reason: "ironwoodBalance" };
  if (!amount) return { kind: "invalid", reason: "amount" };
  if (balance + ironwood > maxSupply) return { kind: "invalid", reason: "supply" };
  if (amount > balance) return { kind: "invalid", reason: "overBalance" };

  // ZIP 317 revision 2. All assumed action totals exceed the two-action floor.
  const fee = 1_000n * BigInt(logicalActions);
  if (amount <= fee) return { kind: "invalid", reason: "fee" };
  const credited = amount - fee;
  const remaining = balance - amount;
  const review = assessProposal({
    inputs: [source],
    recipients: ["ironwood"],
    change: remaining > 0n ? [source] : [],
  });
  // Orchard change assumes the same expanded receiver. The engine can assess
  // visibility even though this receiver condition cannot be checked from classes.
  const recipient = review.recipients[0];
  if (
    review.status === "restricted" ||
    review.sender !== "hidden" ||
    recipient?.address !== "hidden" ||
    recipient.amount !== "inferable"
  )
    return { kind: "invalid", reason: "input" };
  return {
    kind: "simulated",
    source,
    destination: "ironwood",
    before: { source: formatZec(balance), ironwood: formatZec(ironwood) },
    after: { source: formatZec(remaining), ironwood: formatZec(ironwood + credited) },
    amount: formatZec(amount),
    logicalActions,
    fee: formatZec(fee),
    credited: formatZec(credited),
    visibility: {
      sender: review.sender,
      recipient: recipient.address,
      amount: recipient.amount,
      fee: review.fee,
    },
  };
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
