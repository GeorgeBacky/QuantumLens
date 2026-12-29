import type { WalletReview } from "../components/send/quantumLens";
import { native } from "../electronBridge";
import RPC from "./rpc";

jest.mock("../electronBridge");

const payments = [
  { address: "synthetic-shielded", amount: 30_000, memo: "synthetic memo" },
  { address: "synthetic-transparent", amount: 20_000 },
];
const review: WalletReview = {
  reviewId: "00000000000000000000000000000001",
  fee: 40_000,
  privacy: {
    model: "mainnet-nu8",
    scope: "mainnet",
    status: "partial",
    sender: "public",
    recipients: [
      { address: "hidden", amount: "unknown" },
      { address: "public", amount: "public" },
    ],
    change: ["hidden"],
    fee: "public",
  },
};
const txids = ["ab".repeat(32), "cd".repeat(32)];
const diagnostic = "synthetic private diagnostic";
const unknownStatus = "quantumlens-send-unknown";
const changed = "quantumlens-review-changed";

// Keep the real stop, poll, spend and restart sequence. Only its external
// actions are mocked, so these tests need neither a wallet nor a sync engine.
const calls: string[] = [];
let rpc: RPC;
let reply: () => Promise<string>;

beforeEach(() => {
  jest.clearAllMocks();
  calls.length = 0;
  rpc = Object.create(RPC.prototype) as RPC;
  jest.spyOn(rpc, "clearTimers").mockImplementation(async () => {
    calls.push("clearTimers");
  });
  jest.spyOn(rpc, "configure").mockImplementation(async () => {
    calls.push("configure");
  });
  jest.mocked(native.stop_sync).mockImplementation(async () => {
    calls.push("stop_sync");
    return "Stopping sync task...";
  });
  jest.mocked(native.poll_sync).mockImplementation(async () => {
    calls.push("poll_sync");
    return "Sync task has not been launched.";
  });
  reply = async () => JSON.stringify({ txids });
  jest.mocked(native.confirm).mockImplementation(async () => {
    calls.push("confirm");
    return reply();
  });
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

function expectNoFallbackOrDiagnostics() {
  expect(native.send).not.toHaveBeenCalled();
  expect(native.clear_proposal).not.toHaveBeenCalled();
  expect(console.error).not.toHaveBeenCalled();
  expect(console.warn).not.toHaveBeenCalled();
  expect(console.log).not.toHaveBeenCalled();
  expect(RPC.spendsInFlight).toBe(0);
}

function expectOneConfirmation() {
  expect(calls).toEqual(["clearTimers", "stop_sync", "poll_sync", "confirm", "configure"]);
  expect(native.confirm).toHaveBeenCalledTimes(1);
  expectNoFallbackOrDiagnostics();
}

it("confirms exactly the reviewed batch, including memo, fee and report, with sync stopped", async () => {
  await expect(rpc.sendReviewedTransaction(payments, review)).resolves.toBe(txids.join(", "));
  expectOneConfirmation();
  const args = jest.mocked(native.confirm).mock.calls[0];
  expect(args).toHaveLength(1);
  expect(JSON.parse(args[0]!)).toStrictEqual({ kind: "quantumlens-reviewed", payments, ...review });
});

it("requires a fresh review after drift and never retries automatically", async () => {
  reply = async () => JSON.stringify({ error: changed });
  await expect(rpc.sendReviewedTransaction(payments, review)).rejects.toEqual(new Error(changed));
  expectOneConfirmation();
});

it.each([
  JSON.stringify({ error: diagnostic }),
  JSON.stringify({ error: diagnostic, txids }),
  JSON.stringify({ txids: [diagnostic] }),
  JSON.stringify({ txids: [txids[0], null] }),
  JSON.stringify({ txids: [] }),
  "null",
  diagnostic,
  "",
])("hides malformed or failed confirmation #%# and never retries", async (raw) => {
  reply = async () => raw;
  await expect(rpc.sendReviewedTransaction(payments, review)).rejects.toEqual(new Error(unknownStatus));
  expectOneConfirmation();
});

it("hides a rejected native call without retrying a payment that might have gone out", async () => {
  reply = async () => {
    throw new Error(diagnostic);
  };
  await expect(rpc.sendReviewedTransaction(payments, review)).rejects.toEqual(new Error(unknownStatus));
  expectOneConfirmation();
});

it("does not confirm when sync fails to stop and keeps its diagnostic private", async () => {
  jest.mocked(native.stop_sync).mockRejectedValueOnce(new Error(diagnostic));
  await expect(rpc.sendReviewedTransaction(payments, review)).rejects.toEqual(
    new Error("quantumlens-sync-unconfirmed"),
  );
  expect(native.confirm).not.toHaveBeenCalled();
  expect(rpc.configure).toHaveBeenCalledTimes(1);
  expectNoFallbackOrDiagnostics();
});

it("does not retry after a sync restart failure following confirmation", async () => {
  jest.mocked(rpc.configure).mockRejectedValueOnce(new Error(diagnostic));
  await expect(rpc.sendReviewedTransaction(payments, review)).rejects.toEqual(new Error(unknownStatus));
  expect(native.confirm).toHaveBeenCalledTimes(1);
  expect(rpc.configure).toHaveBeenCalledTimes(1);
  expectNoFallbackOrDiagnostics();
});

it("leaves an in-flight spend alone and requires review again", async () => {
  await expect(RPC.spending(() => rpc.sendReviewedTransaction(payments, review))).rejects.toEqual(new Error(changed));
  expect(calls).toEqual([]);
  expect(native.confirm).not.toHaveBeenCalled();
  expectNoFallbackOrDiagnostics();
});

it.each(["", "bad payload", "{}", '{"sync_failed":{"reason":"sensitive"}}', '{"sync_complete":null}'])(
  "requires a confirmed sync stop #%#",
  async (result) => {
    jest.mocked(native.poll_sync).mockResolvedValueOnce(result);
    await expect(rpc.sendReviewedTransaction(payments, review)).rejects.toEqual(
      new Error("quantumlens-sync-unconfirmed"),
    );
    expect(native.confirm).not.toHaveBeenCalled();
    expectNoFallbackOrDiagnostics();
  },
);
it("withholds the payment when polling throws", async () => {
  jest.mocked(native.poll_sync).mockRejectedValueOnce(new Error(diagnostic));
  await expect(rpc.sendReviewedTransaction(payments, review)).rejects.toEqual(
    new Error("quantumlens-sync-unconfirmed"),
  );
  expect(native.confirm).not.toHaveBeenCalled();
});
it("withholds the payment on timeout", async () => {
  jest.useFakeTimers();
  try {
    jest.mocked(native.poll_sync).mockResolvedValue("Sync task is not complete.");
    await Promise.all([
      expect(rpc.sendReviewedTransaction(payments, review)).rejects.toEqual(new Error("quantumlens-sync-unconfirmed")),
      jest.advanceTimersByTimeAsync(31_000),
    ]);
    expect(native.confirm).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

it("allows a completed sync report with an explicit end height", async () => {
  jest.mocked(native.poll_sync).mockImplementationOnce(async () => {
    calls.push("poll_sync");
    return '{"sync_complete":{"sync_end_height":110}}';
  });
  await expect(rpc.sendReviewedTransaction(payments, review)).resolves.toBe(txids.join(", "));
  expectOneConfirmation();
});

it.each(["stop", "confirm", "restart"])(
  "reserves the wallet through %s and rejects overlapping spends",
  async (step) => {
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    async function pause() {
      entered.resolve();
      await resume.promise;
    }
    if (step === "stop") {
      jest.mocked(native.stop_sync).mockImplementationOnce(async () => {
        calls.push("stop_sync");
        await pause();
        return "Sync already stopped.";
      });
    } else if (step === "restart") {
      jest.mocked(rpc.configure).mockImplementationOnce(async () => {
        calls.push("configure");
        await pause();
      });
    } else {
      reply = async () => {
        await pause();
        return JSON.stringify({ txids });
      };
    }

    const first = rpc.sendReviewedTransaction(payments, review);
    await entered.promise;
    try {
      const snapshot = [...calls];
      await expect(rpc.shieldTransparentBalanceToIronwood()).rejects.toThrow("in progress");
      await expect(rpc.sendReviewedTransaction(payments, review)).rejects.toEqual(new Error(changed));
      await expect(rpc.resumeSwapDeposit()).rejects.toThrow("in progress");
      // A previous cycle's poll can request a restart after timers have stopped.
      await rpc.refreshSync();
      expect(native.run_sync).not.toHaveBeenCalled();
      expect(native.shield).not.toHaveBeenCalled();
      expect(native.resume_swap_deposit).not.toHaveBeenCalled();
      expect(calls).toEqual(snapshot);
    } finally {
      resume.resolve();
    }
    await expect(first).resolves.toBe(txids.join(", "));
    expectOneConfirmation();
  },
);

it("keeps a shield's successful proposal until the matching legacy confirmation", async () => {
  const quote = Promise.withResolvers<string>();
  const entered = Promise.withResolvers<void>();
  jest.mocked(native.shield).mockImplementationOnce(() => {
    entered.resolve();
    return quote.promise;
  });
  const shielding = rpc.shieldTransparentBalanceToIronwood();
  await entered.promise;
  await expect(rpc.sendReviewedTransaction(payments, review)).rejects.toEqual(new Error(changed));
  expect(rpc.configure).not.toHaveBeenCalled();
  quote.resolve('{"value_to_shield":100000,"fee":10000}');
  await expect(shielding).resolves.toBe(txids.join(", "));
  expect(native.confirm).toHaveBeenCalledWith();
  expectOneConfirmation();
});

it("rejects a spend while an earlier sync launch is still outstanding", async () => {
  Object.assign(rpc, { inFlight: new Set<string>() });
  const launch = Promise.withResolvers<string>();
  jest.mocked(native.run_sync).mockReturnValueOnce(launch.promise);
  const starting = rpc.refreshSync();
  await expect(rpc.sendReviewedTransaction(payments, review)).rejects.toEqual(
    new Error("quantumlens-sync-unconfirmed"),
  );
  expect(calls).toEqual([]);
  launch.resolve("Launching sync task...");
  await starting;
  jest.mocked(console.log).mockClear();
  await expect(rpc.sendReviewedTransaction(payments, review)).resolves.toBe(txids.join(", "));
  expectOneConfirmation();
});

it.each(["stop_sync", "poll_sync"] as const)("times out a stalled %s and ignores its late success", async (method) => {
  jest.useFakeTimers();
  try {
    const late = Promise.withResolvers<string>();
    jest.mocked(native[method]).mockReturnValueOnce(late.promise);
    await Promise.all([
      expect(rpc.sendReviewedTransaction(payments, review)).rejects.toEqual(new Error("quantumlens-sync-unconfirmed")),
      jest.advanceTimersByTimeAsync(31_000),
    ]);
    expect(rpc.configure).toHaveBeenCalledTimes(1);
    expect(RPC.spendsInFlight).toBe(0);
    late.resolve(method === "stop_sync" ? "Stopping sync task..." : "Sync task has not been launched.");
    await jest.advanceTimersByTimeAsync(1_000);
    expect(native.confirm).not.toHaveBeenCalled();
    expect(rpc.configure).toHaveBeenCalledTimes(1);
    expectNoFallbackOrDiagnostics();
  } finally {
    jest.useRealTimers();
  }
});

it("does not propose a shield or confirm a payment on an unrecognized stop reply", async () => {
  jest.mocked(native.stop_sync).mockResolvedValue(diagnostic);
  await expect(rpc.shieldTransparentBalanceToIronwood()).rejects.toThrow("Sync stop was not confirmed.");
  await expect(rpc.sendReviewedTransaction(payments, review)).rejects.toEqual(
    new Error("quantumlens-sync-unconfirmed"),
  );
  expect(native.shield).not.toHaveBeenCalled();
  expect(native.poll_sync).not.toHaveBeenCalled();
  expect(native.confirm).not.toHaveBeenCalled();
  expect(rpc.configure).toHaveBeenCalledTimes(2);
  expectNoFallbackOrDiagnostics();
});

it("reports a native refusal when sync started between the last poll and the exclusive wallet lock", async () => {
  reply = async () => '{"error":"quantumlens-sync-unconfirmed"}';
  await expect(rpc.sendReviewedTransaction(payments, review)).rejects.toEqual(
    new Error("quantumlens-sync-unconfirmed"),
  );
  expectOneConfirmation();
});
