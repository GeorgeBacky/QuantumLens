// node --test scripts/quantumlens-ipc.test.js
// Run the real preload and spend handlers in isolation. No Electron, wallet,
// network, native binary or device prompt is loaded by this test.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { guardIpcHandle } = require("../public/ipcSender");

const source = (file) => readFileSync(path.join(__dirname, "../public", file), "utf8");
const main = source("electron.js");
const spend = main.slice(main.indexOf("const SPEND_DECLINED"), main.indexOf('ipcMain.handle("native:delete_wallet"'));
const shieldResult = '{"value_to_shield":100000,"fee":10000}';
const quote = JSON.stringify({ kind: "quantumlens-quote", payments: [] });
const preview = JSON.stringify({ kind: "quantumlens-preview", payments: [] });
const reviewed = (reviewId) =>
  JSON.stringify({
    kind: "quantumlens-reviewed",
    payments: [{ address: "fixture", amount: 5, memo: "private" }],
    fee: 10000,
    privacy: { status: "unavailable" },
    reviewId,
  });

function bridge({ prompt = () => true, requireAuth = true, result = '{"txids":["fixture"]}', replies = {} } = {}) {
  const handlers = new Map();
  const ipcMain = { handle: (name, fn) => handlers.set(name, fn) };
  guardIpcHandle(ipcMain, "file://");
  const calls = {
    prompts: 0,
    confirms: [],
    sends: [],
    actions: [],
    now: 1000000,
  };
  const action = (method, fallback) => async () => {
    calls.actions.push(method);
    return replies[method] ? replies[method]() : fallback;
  };
  const native = {
    send: async (raw) => {
      calls.sends.push(raw);
      return replies.send ? replies.send(raw) : '{"fee":10000}';
    },
    confirm: async (...args) => {
      calls.confirms.push(args);
      return replies.confirm ? replies.confirm(...args) : result;
    },
    shield: action("shield", shieldResult),
    preview_shield: action("preview_shield", shieldResult),
    clear_proposal: action("clear_proposal", "OK"),
    send_swap_deposit: action("send_swap_deposit", result),
    resume_swap_deposit: action("resume_swap_deposit", result),
    deinitialize: action("deinitialize", "OK"),
  };
  vm.runInNewContext(spend, {
    ipcMain,
    requireNative: () => native,
    getRequireAuth: async () => requireAuth,
    confirmPresence: () => prompt(++calls.prompts),
    Date: { now: () => calls.now },
  });
  const renderer = (id) => {
    let api;
    const event = {
      sender: { id },
      senderFrame: { url: "file:///index.html", parent: null },
    };
    const electron = {
      contextBridge: { exposeInMainWorld: (_, value) => (api = value) },
      ipcRenderer: {
        invoke: async (name, ...args) => handlers.get(name)(event, ...args),
      },
    };
    vm.runInNewContext(source("preload.js"), {
      require: () => electron,
      process: { env: {} },
    });
    return {
      ...api.native,
      authorize: (...args) => api.ipcRenderer.invoke("spend:authorize", ...args),
      cancel: (reviewId) => api.ipcRenderer.invoke("spend:cancel-review", reviewId),
    };
  };
  return { ...renderer(1), calls, renderer };
}

test("a reviewed confirmation forwards its complete payload once, even when native reports an error", async () => {
  const ipc = bridge({ result: '{"error":"stale"}' });
  assert.equal(await ipc.authorize("review-1"), true);
  const payload = reviewed("review-1");
  assert.equal(JSON.parse(await ipc.confirm(payload)).error, "stale");
  assert.deepEqual(ipc.calls.confirms, [[payload]]);
  assert.ok(JSON.parse(await ipc.confirm(payload)).error);
  assert.equal(ipc.calls.confirms.length, 1);
  assert.equal(ipc.calls.prompts, 1);
});

test("other reviews, renderers and legacy confirms cannot use the reviewed grant", async () => {
  const ipc = bridge({ prompt: (n) => n === 1 });
  await ipc.authorize("review-A");
  assert.ok(JSON.parse(await ipc.confirm(reviewed("review-B"))).error);
  assert.ok(JSON.parse(await ipc.renderer(2).confirm(reviewed("review-A"))).error);
  assert.ok(JSON.parse(await ipc.confirm()).error);
  await ipc.confirm(reviewed("review-A"));
  assert.deepEqual(ipc.calls.confirms, [[reviewed("review-A")]]);
  assert.equal(ipc.calls.prompts, 1);
});

test("a reviewed send cannot inherit a shield exemption or an unbound device authorization", async () => {
  const ipc = bridge();
  await ipc.shield();
  assert.ok(JSON.parse(await ipc.confirm(reviewed("A"))).error);
  await ipc.confirm();
  assert.equal(await ipc.authorize(), true);
  assert.ok(JSON.parse(await ipc.confirm(reviewed("A"))).error);
  assert.deepEqual(ipc.calls.confirms, [[]]);
});

test("cancelling while the device prompt is open discards that preview and ignores late approval", async () => {
  const started = Promise.withResolvers();
  const answer = Promise.withResolvers();
  const ipc = bridge({
    prompt: () => {
      started.resolve();
      return answer.promise;
    },
  });
  const pending = ipc.authorize("A");
  await started.promise;
  await ipc.cancel("A");
  answer.resolve(true);
  assert.equal(await pending, false);
  assert.deepEqual(ipc.calls.sends, ['{"kind":"quantumlens-discard","reviewId":"A"}']);
  assert.ok(JSON.parse(await ipc.confirm(reviewed("A"))).error);
  assert.deepEqual(ipc.calls.confirms, []);
});

test("cancelling a different preview leaves the open one intact, cancelling the open one revokes it", async () => {
  const ipc = bridge();
  await ipc.authorize("A");
  await ipc.cancel("old");
  await ipc.confirm(reviewed("A"));
  await ipc.authorize("B");
  await ipc.cancel("B");
  assert.ok(JSON.parse(await ipc.confirm(reviewed("B"))).error);
  assert.deepEqual(ipc.calls.confirms, [[reviewed("A")]]);
});

test("a declined prompt leaves the preview available for a fresh manual authorization", async () => {
  const ipc = bridge({ prompt: (n) => n > 1 });
  assert.equal(await ipc.authorize("A"), false);
  assert.ok(JSON.parse(await ipc.confirm(reviewed("A"))).error);
  assert.equal(await ipc.authorize("A"), true);
  await ipc.confirm(reviewed("A"));
  assert.equal(ipc.calls.prompts, 2);
  assert.deepEqual(ipc.calls.sends, []);
  assert.deepEqual(ipc.calls.confirms, [[reviewed("A")]]);
});

test("a reviewed grant expires after two minutes or a clock rollback", async () => {
  const ipc = bridge();
  for (const delta of [120001, -1]) {
    await ipc.authorize("A");
    ipc.calls.now += delta;
    assert.ok(JSON.parse(await ipc.confirm(reviewed("A"))).error);
  }
  assert.deepEqual(ipc.calls.confirms, []);
});

test("invalid identifiers and malformed payloads stay local and out of error text", async () => {
  const ipc = bridge();
  for (const id of ["", null, 123, "a b", "a".repeat(129)]) {
    assert.equal(await ipc.authorize(id), false);
    await ipc.cancel(id);
    assert.ok(JSON.parse(await ipc.confirm(reviewed(id))).error);
  }
  for (const bad of [null, {}, "private{", '{"kind":"other","reviewId":"private"}']) {
    const message = JSON.parse(await ipc.confirm(bad)).error;
    assert.ok(message);
    assert.doesNotMatch(message, /private/);
  }
  assert.equal(ipc.calls.prompts, 0);
  assert.deepEqual(ipc.calls.confirms, []);
  assert.deepEqual(ipc.calls.sends, []);
});

test("only a true no-argument call can request unbound authorization", async () => {
  const ipc = bridge();
  assert.equal(await ipc.authorize(undefined), false);
  assert.equal(await ipc.authorize("A", "B"), false);
  assert.equal(ipc.calls.prompts, 0);
});

test("only a true no-argument call can take the legacy confirm path", async () => {
  const ipc = bridge();
  await ipc.shield();
  assert.ok(JSON.parse(await ipc.confirm(undefined)).error);
  assert.equal(await ipc.authorize("A"), false);
  assert.ok(JSON.parse(await ipc.confirm(reviewed("A"), "extra")).error);
  assert.deepEqual(ipc.calls.confirms, []);
});

test("the legacy send, shield exemption, and one-use device authorization retain no-argument confirm", async () => {
  const ipc = bridge();
  await ipc.authorize();
  await ipc.send("[]");
  await ipc.confirm();
  assert.ok(JSON.parse(await ipc.confirm()).error);
  await ipc.send("[]");
  await ipc.confirm();
  await ipc.shield();
  await ipc.confirm();
  assert.equal(ipc.calls.prompts, 2);
  assert.deepEqual(ipc.calls.sends, ["[]", "[]"]);
  assert.deepEqual(ipc.calls.confirms, [[], [], []]);
});

test("turning off device authentication skips the OS prompt but still binds the review", async () => {
  const ipc = bridge({ requireAuth: false });
  assert.equal(await ipc.authorize("A"), true);
  assert.ok(JSON.parse(await ipc.confirm(reviewed("B"))).error);
  await ipc.confirm(reviewed("A"));
  assert.equal(ipc.calls.prompts, 0);
  assert.deepEqual(ipc.calls.confirms, [[reviewed("A")]]);
});

test("preview does not take a pending shield and its authorization cannot be reused", async () => {
  const ipc = bridge();
  await ipc.shield();
  for (const kind of ["quantumlens-quote", "quantumlens-preview"])
    await ipc.send(JSON.stringify({ kind, payments: [] }));
  assert.equal(await ipc.authorize("review-3"), false);
  assert.equal(JSON.parse(await ipc.confirm(reviewed("review-3"))).error, "quantumlens-review-changed");
  assert.equal(ipc.calls.confirms.length, 0);
  await ipc.confirm();
  assert.deepEqual(ipc.calls.confirms, [[]]);
  assert.equal(ipc.calls.prompts, 0);
  assert.ok(JSON.parse(await ipc.confirm(reviewed("review-3"))).error);
});

async function expectBusy(ipc) {
  for (const attempt of [
    () => ipc.shield(),
    () => ipc.send("[]"),
    () => ipc.clear_proposal(),
    () => ipc.send_swap_deposit("fixture", 5, ""),
    () => ipc.resume_swap_deposit(""),
    () => ipc.confirm(reviewed("other")),
  ]) {
    assert.ok(JSON.parse(await attempt()).error);
  }
  assert.equal(await ipc.authorize("other"), false);
  assert.equal(await ipc.authorize(), false);
}

test("overlapping shield quotes cannot propose, clear, authorize or change a pending shield", async () => {
  const slow = Promise.withResolvers();
  const fast = Promise.withResolvers();
  const quotes = [slow.promise, fast.promise];
  const ipc = bridge({ replies: { preview_shield: () => quotes.shift() } });
  const first = ipc.preview_shield();
  const second = ipc.preview_shield();
  fast.resolve(shieldResult);
  assert.equal(await second, shieldResult);
  assert.ok(JSON.parse(await ipc.confirm()).error);
  await ipc.shield();
  slow.resolve('{"error":"scan required"}');
  await first;
  await expectBusy(ipc);
  await ipc.cancel("obsolete");
  assert.ok(JSON.parse(await ipc.renderer(2).confirm()).error);
  await ipc.confirm();
  assert.deepEqual(ipc.calls.actions, ["preview_shield", "preview_shield", "shield"]);
  assert.deepEqual(ipc.calls.confirms, [[]]);
  assert.equal(ipc.calls.prompts, 0);
});

test("an outstanding shield quote can complete after a reviewed send without granting bare confirmation", async () => {
  const slow = Promise.withResolvers();
  const ipc = bridge({ replies: { preview_shield: () => slow.promise } });
  const pending = ipc.preview_shield();
  assert.equal(await ipc.authorize("A"), true);
  await ipc.confirm(reviewed("A"));
  slow.resolve(shieldResult);
  await pending;
  assert.ok(JSON.parse(await ipc.confirm()).error);
  assert.deepEqual(ipc.calls.actions, ["preview_shield"]);
  assert.deepEqual(ipc.calls.confirms, [[reviewed("A")]]);
});

test("proposal creation, the gap before bare confirmation and the native spend all exclude competing writes", async () => {
  for (const kind of ["shield", "send"]) {
    const proposal = Promise.withResolvers();
    const confirmation = Promise.withResolvers();
    const ipc = bridge({
      replies: {
        [kind]: () => proposal.promise,
        confirm: () => confirmation.promise,
      },
    });
    const pending = kind === "shield" ? ipc.shield() : ipc.send("[]");
    await expectBusy(ipc);
    assert.ok(JSON.parse(await ipc.confirm()).error);
    proposal.resolve(kind === "shield" ? shieldResult : '{"fee":10000}');
    await pending;
    await expectBusy(ipc);
    assert.ok(JSON.parse(await ipc.renderer(2).confirm()).error);
    const sending = ipc.confirm();
    await expectBusy(ipc);
    assert.ok(JSON.parse(await ipc.confirm()).error);
    confirmation.resolve('{"txids":["fixture"]}');
    await sending;
    assert.equal(ipc.calls.prompts, kind === "shield" ? 0 : 1);
    assert.deepEqual(ipc.calls.confirms, [[]]);
    assert.deepEqual(ipc.calls.actions, kind === "shield" ? ["shield"] : []);
    assert.deepEqual(ipc.calls.sends, kind === "shield" ? [] : ["[]"]);
    assert.equal(await ipc.authorize("next"), true);
  }
});

test("a stale clear is exclusive until its response, including rejection", async () => {
  for (const fail of [false, true]) {
    const clearing = Promise.withResolvers();
    const ipc = bridge({ replies: { clear_proposal: () => clearing.promise } });
    const pending = ipc.clear_proposal();
    await expectBusy(ipc);
    if (fail) {
      clearing.reject(new Error("clear failed"));
      await assert.rejects(pending);
    } else {
      clearing.resolve("OK");
      await pending;
    }
    await ipc.shield();
    await ipc.confirm();
    assert.deepEqual(ipc.calls.actions, ["clear_proposal", "shield"]);
    assert.deepEqual(ipc.calls.confirms, [[]]);
    assert.equal(ipc.calls.prompts, 0);
  }
});

test("an authorized review keeps its slot through competing prompts, previews, late cancels and confirmation", async () => {
  const answer = Promise.withResolvers();
  const sending = Promise.withResolvers();
  const ipc = bridge({
    prompt: () => answer.promise,
    replies: { confirm: () => sending.promise },
  });
  const approval = ipc.authorize("A");
  await expectBusy(ipc);
  assert.ok(JSON.parse(await ipc.confirm(reviewed("A"))).error);
  answer.resolve(true);
  assert.equal(await approval, true);
  await expectBusy(ipc);
  assert.ok(JSON.parse(await ipc.send(preview)).error);
  await ipc.send(quote);
  await ipc.preview_shield();
  await ipc.renderer(2).send(JSON.stringify({ kind: "quantumlens-discard", reviewId: "A" }));
  await ipc.cancel("old");
  const pending = ipc.confirm(reviewed("A"));
  await expectBusy(ipc);
  assert.ok(JSON.parse(await ipc.confirm()).error);
  assert.ok(JSON.parse(await ipc.confirm(reviewed("A"))).error);
  sending.reject(new Error("lost reply"));
  await assert.rejects(pending);
  assert.deepEqual(ipc.calls.actions, ["preview_shield"]);
  assert.deepEqual(ipc.calls.sends, [quote, '{"kind":"quantumlens-discard","reviewId":"old"}']);
  assert.deepEqual(ipc.calls.confirms, [[reviewed("A")]]);
  assert.equal(ipc.calls.prompts, 1);
  assert.equal(await ipc.authorize("next"), true);
});

test("failed, malformed or abandoned shields cannot exempt a later payment", async () => {
  for (const raw of ["{}", "null", "bad", '{"error":"failed"}', '{"fee":1}', shieldResult]) {
    const ipc = bridge({ replies: { shield: () => raw } });
    const result = await ipc.shield();
    if (raw === shieldResult) ipc.calls.now += 120001;
    else assert.ok(JSON.parse(result).error);
    assert.ok(JSON.parse(await ipc.confirm()).error);
    await ipc.send("[]");
    await ipc.confirm();
    assert.equal(ipc.calls.prompts, 1);
    assert.deepEqual(ipc.calls.confirms, [[]]);
  }
});

test("a legacy grant cannot cross windows or survive a failed proposal", async () => {
  const results = ['{"error":"failed"}', '{"fee":10000}'];
  const ipc = bridge({ replies: { send: () => results.shift() } });
  assert.equal(await ipc.authorize(), true);
  assert.ok(JSON.parse(await ipc.renderer(2).send("[]")).error);
  assert.ok(JSON.parse(await ipc.send("[]")).error);
  await ipc.send("[]");
  await ipc.confirm();
  assert.equal(ipc.calls.prompts, 2);
  assert.deepEqual(ipc.calls.confirms, [[]]);
});

test("closing the wallet invalidates each kind of pending approval", async () => {
  const ipc = bridge();
  await ipc.shield();
  await ipc.deinitialize();
  assert.ok(JSON.parse(await ipc.confirm()).error);
  await ipc.authorize("A");
  await ipc.deinitialize();
  assert.ok(JSON.parse(await ipc.confirm(reviewed("A"))).error);
  assert.deepEqual(ipc.calls.confirms, []);
});

test("a device reply from a closed wallet cannot authorize another wallet", async () => {
  const prompt = Promise.withResolvers();
  const ipc = bridge({ prompt: () => prompt.promise });
  const pending = ipc.authorize("A");
  await ipc.deinitialize();
  prompt.resolve(true);
  assert.equal(await pending, false);
  assert.ok(JSON.parse(await ipc.confirm(reviewed("A"))).error);
  assert.deepEqual(ipc.calls.confirms, []);
  assert.equal(await ipc.authorize("next"), true);
});

test("a delayed review cannot overwrite another active review or hold the gate after an error", async () => {
  const pending = Promise.withResolvers();
  const ipc = bridge({ replies: { send: () => pending.promise } });
  const first = ipc.send(preview);
  assert.ok(JSON.parse(await ipc.renderer(2).send(preview)).error);
  assert.equal(await ipc.authorize("obsolete"), false);
  pending.reject(new Error("preview failed"));
  await assert.rejects(first);
  assert.equal(await ipc.authorize("next"), true);
  await ipc.confirm(reviewed("next"));
  assert.deepEqual(ipc.calls.sends, [preview]);
  assert.deepEqual(ipc.calls.confirms, [[reviewed("next")]]);
});

test("the renderer never receives a successful review from a previous wallet session", async () => {
  const pending = Promise.withResolvers();
  const ipc = bridge({ replies: { send: () => pending.promise } });
  const first = ipc.send(preview);
  await ipc.deinitialize();
  pending.resolve('{"reviewId":"old","fee":10000}');
  assert.deepEqual(JSON.parse(await first), {
    error: "quantumlens-preview-failed",
  });
});

const compare = JSON.stringify({
  kind: "quantumlens-compare",
  reviewId: "A",
  address: "fixture-ua",
});

test("only the renderer with a live preview can compare, without gaining permission to send", async () => {
  const ipc = bridge({
    replies: {
      send: (raw) => (raw === preview ? '{"reviewId":"A","fee":3000}' : '{"fee":2000}'),
    },
  });
  assert.ok(JSON.parse(await ipc.send(compare)).error);
  await ipc.send(preview);
  assert.ok(JSON.parse(await ipc.renderer(2).send(compare)).error);
  for (const patch of [{ reviewId: "B" }, { address: "" }, { address: "u".repeat(2049) }, { amount: 1 }]) {
    assert.ok(JSON.parse(await ipc.send(JSON.stringify({ ...JSON.parse(compare), ...patch }))).error);
  }
  assert.deepEqual(JSON.parse(await ipc.send(compare)), { fee: 2000 });
  assert.deepEqual(ipc.calls.sends, [preview, compare]);
  assert.equal(ipc.calls.prompts, 0);
  assert.ok(JSON.parse(await ipc.confirm(reviewed("A"))).error);
  assert.ok(JSON.parse(await ipc.confirm()).error);
  assert.equal(await ipc.authorize("A"), true);
  assert.ok(JSON.parse(await ipc.send(compare)).error);
  await ipc.confirm(reviewed("A"));
  assert.ok(JSON.parse(await ipc.send(compare)).error);
  assert.deepEqual(ipc.calls.confirms, [[reviewed("A")]]);
});

for (const action of ["cancel", "deinitialize"]) {
  test(`a late comparison after ${action} is discarded and cannot authorize a spend`, async () => {
    const pending = Promise.withResolvers();
    const ipc = bridge({
      replies: {
        send: (raw) => (raw === compare ? pending.promise : '{"reviewId":"A","fee":3000}'),
      },
    });
    await ipc.send(preview);
    const request = ipc.send(compare);
    assert.equal(await ipc.authorize("A"), false);
    assert.ok(JSON.parse(await ipc.send(compare)).error);
    if (action === "cancel") await ipc.cancel("A");
    else await ipc.deinitialize();
    pending.resolve('{"fee":2000}');
    assert.ok(JSON.parse(await request).error);
    assert.ok(JSON.parse(await ipc.send(compare)).error);
    assert.equal(ipc.calls.prompts, 0);
    assert.deepEqual(ipc.calls.confirms, []);
  });
}

test("a failed native shield and both swap paths release the gate on rejection", async () => {
  for (const method of ["shield", "send_swap_deposit", "resume_swap_deposit"]) {
    const response = Promise.withResolvers();
    const ipc = bridge({ replies: { [method]: () => response.promise } });
    const pending = ipc[method]();
    await expectBusy(ipc);
    response.reject(new Error("native failed"));
    await assert.rejects(pending);
    assert.ok(JSON.parse(await ipc.confirm()).error);
    assert.equal(await ipc.authorize("next"), true);
    assert.deepEqual(ipc.calls.actions, [method]);
  }
});
