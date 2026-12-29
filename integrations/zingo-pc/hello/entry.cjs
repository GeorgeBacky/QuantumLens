const { app, BrowserWindow, ipcMain, session, Menu } = require("electron");
const { createHash } = require("node:crypto");
const { readFileSync, writeFileSync, mkdtempSync, mkdirSync } = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { createSpend } = require("./spend.cjs");
const { denialStage, trial } = require("./session.cjs");

const probe = process.argv.includes("--preflight");
const denialOnly = process.argv.includes("--denial-only");
const output = process.env.QL_REPORT;
const work = process.env.QL_FIXTURE;
if (
  process.platform !== "win32" ||
  (denialOnly && probe) ||
  process.env.QUANTUMLENS_REGTEST_HELLO !== "1" ||
  !output ||
  !path.isAbsolute(output) ||
  !work?.startsWith("/")
)
  process.exit(2);
const profile = mkdtempSync(path.join(app.getPath("temp"), "ql-zingo-"));
app.setPath("userData", profile);
app.setPath("sessionData", profile);
const tmp = path.join(profile, "transient");
mkdirSync(tmp);
process.env.TMP = process.env.TEMP = tmp;
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("disable-component-update");
app.commandLine.appendSwitch("disable-crash-reporter");
const page = pathToFileURL(path.join(__dirname, "index.html")).href;
const history = [];
let win;
let consumed = false;
let completed = false;
let denied = false;
let last;
function report(stage) {
  if (denialOnly && stage === "no-payment") {
    stage = denialStage(history);
    denied = stage === "no-payment";
  }
  last = stage;
  history.push(stage);
  if (stage === "signing") consumed = true;
  if (stage === "confirmed") completed = true;
  // Only fixed stage names and build metadata can leave this process.
  writeFileSync(
    output,
    JSON.stringify(
      {
        mode: probe ? "preflight" : denialOnly ? "denial-only" : "interactive",
        branch: "42e13092",
        addon: process.env.QL_DIGEST,
        stages: history,
        ...(completed ? { height: 111, fee: 2000, received: 1, peers: 0, pending: 0 } : {}),
        ...(denied ? { height: 110, peers: 0, pending: 0 } : {}),
      },
      null,
      2,
    ),
  );
  if (win && !win.isDestroyed()) win.webContents.send("ql:status", stage);
}
function fail() {
  if (!completed) report(consumed ? "check-history" : "failed");
  app.exit(1);
}

async function open() {
  const file = path.join(__dirname, "native.node");
  if (createHash("sha256").update(readFileSync(file)).digest("hex") !== process.env.QL_DIGEST)
    throw new Error("Unverified add-on");
  const native = require(file);
  if (native.checkWindowsHello() !== "available") {
    report("unavailable");
    return app.exit(3);
  }
  const { miner } = await import("../regtest/sign.mjs");
  const mine = miner(work);
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((_w, _p, reply) => reply(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.webRequest.onBeforeRequest((details, reply) => {
    const url = details.url;
    reply({
      cancel:
        ![page, new URL("ui.js", page).href, new URL("ui.css", page).href].includes(url) &&
        !url.startsWith("data:"),
    });
  });
  win = new BrowserWindow({
    title: "Zingo PC • QuantumLens • NU8 regtest",
    show: false,
    width: 900,
    height: 900,
    minWidth: 680,
    minHeight: 680,
    backgroundColor: "#061124",
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
      spellcheck: false,
      additionalArguments: denialOnly ? ["--denial-only"] : [],
      preload: path.join(__dirname, "preload.cjs"),
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.on("will-attach-webview", (e) => e.preventDefault());
  win.webContents.on("render-process-gone", fail);
  const spend = createSpend({
    source: readFileSync(path.join(__dirname, "zingo.cjs"), "utf8"),
    BrowserWindow,
    native,
    onAuth: report,
    denialOnly,
  });
  const run = trial({ native, mine, spend, report, probe, denialOnly });
  let destination;
  let authorized = false;
  ipcMain.handle("ql:regtest", async (event, method, value) => {
    if (
      event.sender !== win.webContents ||
      event.senderFrame !== win.webContents.mainFrame ||
      event.senderFrame?.url !== page ||
      consumed ||
      denied ||
      (value !== undefined && (typeof value !== "string" || value.length > 4096))
    )
      throw new Error("Not permitted");
    try {
      switch (method) {
        case "start":
          destination = await run.start(event);
          return destination;
        case "preview":
          return await run.preview(event, value);
        case "parse":
          if (!destination || value !== destination) throw new Error();
          return await native.parse_address(destination);
        case "cancel":
          authorized = false;
          return await run.cancel(event, value);
        case "authorize":
          if (!win.isVisible() || probe) return false;
          authorized = await run.authorize(event, value);
          return authorized;
        case "stop":
          if (authorized) return await native.stop_sync();
          break;
        case "poll":
          if (authorized) return await native.poll_sync();
          break;
        case "confirm":
          if (!denialOnly && authorized) {
            authorized = false;
            return await run.confirm(event, value);
          }
      }
    } catch {
      report(consumed ? "check-history" : "failed");
    }
    throw new Error("Regtest operation stopped");
  });
  win.on("close", (e) => {
    if (consumed && !completed && last !== "check-history") e.preventDefault();
  });
  win.on("closed", () => {
    if (probe) return;
    if (!completed && !consumed && !denied) report("closed");
    app.exit((denialOnly ? denied : completed) ? 0 : 4);
  });
  report("available");
  await win.loadURL(page);
  if (!probe) {
    win.show();
    win.focus();
    return;
  }
  // No click or device prompt. Require the actual Zingo renderer to show
  // the fresh review and its enabled confirmation control.
  for (let i = 0; i < 180; i++) {
    if (last === "failed") throw new Error();
    if (
      last === "reviewed" &&
      (await win.webContents.executeJavaScript(
        '!!document.querySelector(\'[aria-label="Payment visibility"]\') && Array.from(document.querySelectorAll("button")).some(b => !b.disabled && b.innerText.includes("Confirm & send"))',
      ))
    ) {
      const state = mine("verify");
      if (
        !state.fixtures.every(
          (f) => f.coinbase_count === 110 && f.mempool_count === 0 && f.peer_count === 0,
        )
      )
        throw new Error();
      report("preflight-passed");
      return app.exit(0);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("Unrendered review");
}
app.whenReady().then(open).catch(fail);
