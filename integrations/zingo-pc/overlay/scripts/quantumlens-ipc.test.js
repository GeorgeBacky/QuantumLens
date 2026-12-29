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
const reviewed = (reviewId) =>
  JSON.stringify({
    kind: "quantumlens-reviewed",
    payments: [{ address: "fixture", amount: 5, memo: "private" }],
    fee: 10000,
    privacy: { status: "unavailable" },
    reviewId,
  });

function bridge({ prompt = () => true, requireAuth = true, result = '{"txids":["fixture"]}' } = {}) {
  const handlers = new Map();
  const ipcMain = { handle: (name, fn) => handlers.set(name, fn) };
  guardIpcHandle(ipcMain, "file://");
  const calls = { prompts: 0, confirms: [], sends: [], now: 1000000 };
  const native = {
    send: async (raw) => {
      calls.sends.push(raw);
      return "{}";
    },
    confirm: async (...args) => {
      calls.confirms.push(args);
      return result;
    },
    shield: async () => '{"fee":10000}',
    clear_proposal: async () => "OK",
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
    const event = { sender: { id }, senderFrame: { url: "file:///index.html", parent: null } };
    const electron = {
      contextBridge: { exposeInMainWorld: (_, value) => (api = value) },
      ipcRenderer: { invoke: async (name, ...args) => handlers.get(name)(event, ...args) },
    };
    vm.runInNewContext(source("preload.js"), { require: () => electron, process: { env: {} } });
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
  assert.equal(ipc.calls.prompts, 2);
});

test("a reviewed send cannot inherit a shield exemption or an unbound device authorization", async () => {
  const ipc = bridge();
  await ipc.shield();
  assert.ok(JSON.parse(await ipc.confirm(reviewed("A"))).error);
  await ipc.authorize();
  assert.ok(JSON.parse(await ipc.confirm(reviewed("A"))).error);
  assert.deepEqual(ipc.calls.confirms, []);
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
  await ipc.authorize("A");
  assert.ok(JSON.parse(await ipc.confirm(reviewed("A"), "extra")).error);
  assert.deepEqual(ipc.calls.confirms, []);
});

test("the legacy send, shield exemption, and one-use device authorization retain no-argument confirm", async () => {
  const ipc = bridge();
  await ipc.authorize();
  await ipc.send("[]");
  await ipc.confirm();
  await ipc.confirm();
  await ipc.shield();
  await ipc.confirm();
  assert.equal(ipc.calls.prompts, 2);
  assert.deepEqual(ipc.calls.sends, ["[]"]);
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
  await ipc.authorize("review-3");
  assert.equal(JSON.parse(await ipc.confirm(reviewed("review-3"))).error, "quantumlens-review-changed");
  assert.equal(ipc.calls.confirms.length, 0);
  await ipc.confirm();
  assert.deepEqual(ipc.calls.confirms, [[]]);
  assert.equal(ipc.calls.prompts, 1);
  assert.ok(JSON.parse(await ipc.confirm(reviewed("review-3"))).error);
});
