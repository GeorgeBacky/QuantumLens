const { createHash } = require("node:crypto");
const vm = require("node:vm");

// public/electron.js from the pinned prepare.mjs + desktop.patch checkout.
// The VM isolates registrations. Only evaluate the reviewed source.
const DESKTOP_SHA256 = "54e624ffae5775d2dce2f05a6866618c6dead9a3e755e12279f170669746a4a3";
const denied = '{"error":"quantumlens-review-changed"}';

function segments(source) {
  const text = source.replaceAll("\r\n", "\n");
  if (createHash("sha256").update(text).digest("hex") !== DESKTOP_SHA256)
    throw new Error("Unrecognized Zingo PC spend handlers");
  const between = (start, end) => text.slice(text.indexOf(start), text.indexOf(end));
  return [
    between("const withAuthTimeout", 'ipcMain.handle("auth:check"'),
    between("const UNAVAILABLE", "// Universal rule:"),
    between("async function confirmPresence", "const confirmReveal"),
    between("const SPEND_DECLINED", "function guardedSwap"),
  ].join("\n");
}

function createSpend({ source, BrowserWindow, native, onAuth, denialOnly = false }) {
  const handlers = new Map();
  let pending;
  let approved;
  let promptOpen = false;

  const hello = {
    checkWindowsHello() {
      approved = undefined;
      if (
        typeof native?.checkWindowsHello !== "function" ||
        typeof native.verifyWindowsUser !== "function"
      )
        return "not_supported";
      return native.checkWindowsHello();
    },
    async verifyWindowsUser(reason) {
      const request = pending;
      if (!request || request.cancelled || promptOpen) return { success: false };
      // The OS operation can outlive the desktop's timeout. Never let a late
      // response supply evidence for a new prompt.
      promptOpen = true;
      try {
        onAuth("prompt");
        const answer = await native.verifyWindowsUser(reason);
        if (denialOnly && answer?.success === false && request === pending && !request.cancelled)
          onAuth("native-negative");
        request.verified = answer?.success === true && request === pending && !request.cancelled;
        return { success: request.verified };
      } finally {
        promptOpen = false;
      }
    },
  };
  const wallet = {
    send: (raw) => native.send(raw),
    confirm(raw) {
      // The real handler checks sender, review ID, expiry and single use.
      // Independently demand successful Hello verification at the native edge.
      if (denialOnly || !approved || approved.reviewId !== JSON.parse(raw).reviewId) return denied;
      approved = undefined;
      return native.confirm(raw);
    },
  };
  vm.runInNewContext(segments(source), {
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    BrowserWindow,
    process: { platform: "win32" },
    setTimeout: (callback, ms) => setTimeout(callback, ms).unref(),
    getRequireAuth: async () => true,
    getNative: () => hello,
    requireNative(method) {
      if (method !== "send" && method !== "confirm") throw new Error("Unavailable wallet method");
      return wallet;
    },
    // The production fallback cannot open a dialog or approve this trial.
    dialog: {
      showMessageBox() {
        pending.unavailable = true;
        return { response: 0 };
      },
    },
  });

  // The caller binds the trusted window and enforces the fixed regtest
  // payment. Exclude legacy send and unbound authorization or confirmation.
  return {
    async send(event, raw) {
      if (typeof raw !== "string") return denied;
      try {
        const kind = JSON.parse(raw)?.kind;
        if (!["quantumlens-preview", "quantumlens-compare", "quantumlens-quote"].includes(kind))
          return denied;
      } catch {
        return denied;
      }
      return handlers.get("native:send")(event, raw);
    },
    async authorize(event, reviewId) {
      if (arguments.length !== 2 || pending || promptOpen) return false;
      const request = { senderId: event.sender.id, reviewId };
      pending = request;
      try {
        const grant = await handlers.get("spend:authorize")(event, reviewId);
        const verified =
          grant === true && request.verified === true && !request.cancelled && !request.unavailable;
        onAuth(verified ? "verified" : request.unavailable ? "unavailable" : "denied");
        if (verified && !denialOnly) approved = request;
        return verified;
      } finally {
        pending = undefined;
      }
    },
    async cancel(event, reviewId) {
      const matches = (entry) =>
        entry?.reviewId === reviewId && entry?.senderId === event.sender.id;
      if (matches(pending)) pending.cancelled = true;
      if (matches(approved)) approved = undefined;
      return handlers.get("spend:cancel-review")(event, reviewId);
    },
    async confirm(event, raw) {
      if (arguments.length !== 2) return denied;
      return handlers.get("native:confirm")(event, raw);
    },
  };
}

module.exports = { createSpend };
