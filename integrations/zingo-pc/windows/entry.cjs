// Private package only. Keep the upstream desktop and the read-only replay isolated.
const { app, BrowserWindow, Menu, dialog, session } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const check = process.argv.includes("--self-check");
const wallet = process.argv.includes("--desktop");
const title = "Zingo PC Review";
const root = check
  ? fs.mkdtempSync(path.join(app.getPath("temp"), "ql-check-"))
  : path.join(process.env.LOCALAPPDATA, "QuantumLens", "ZingoPCReview");
const data = path.join(root, wallet ? "desktop" : "replay");
fs.mkdirSync(data, { recursive: true });
app.setName(title);
app.setPath("appData", root);
app.setPath("userData", data);
app.setPath("sessionData", data);
app.setAppUserModelId("org.quantumlens.review.zingopc");
app.commandLine.appendSwitch("disable-background-networking");

// No remote control port, no seed or amount in logs. The check runs in a fresh profile.
if (check) {
  setTimeout(() => app.exit(81), 45000).unref();
  app.on("web-contents-created", (_event, contents) => {
    if (contents.getType() !== "window") return;
    contents.once("did-finish-load", async () => {
      try {
        const native = require("./native.node");
        if (typeof native.confirm !== "function" || typeof require("keytar").getPassword !== "function")
          return app.exit(82);
        let closed = false;
        try {
          await native.send(JSON.stringify({ kind: "quantumlens-preview", payments: [] }));
        } catch (error) {
          closed = /Lightclient is not initialized/i.test(error.message);
        }
        if (!closed) return app.exit(83);
        for (let i = 0; i < 80; i++) {
          const ready = await contents.executeJavaScript(
            wallet
              ? "!!document.querySelector('#root button') && document.getElementById('root')?.innerText.trim().length > 15"
              : "document.querySelector('[role=region]')?.innerText.includes('QuantumLens Privacy Review') && document.body.innerText.includes('Regtest simulation') && document.body.innerText.includes('0.25003 ZEC')",
          );
          if (ready) {
            await new Promise((resolve) => setTimeout(resolve, 500));
            const page = await contents.capturePage();
            return app.exit(page.isEmpty() ? 86 : 0);
          }
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        app.exit(84);
      } catch {
        app.exit(85);
      }
    });
  });
}
if (check || !wallet) {
  app.whenReady().then(() => {
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] },
      (_details, done) => done({ cancel: true }),
    );
  });
}

if (wallet) {
  // The full client retains Zingo's network behavior. Only test profiles belong here.
  require("./electron.js");
} else {
  app.whenReady().then(async () => {
    const win = new BrowserWindow({
      title,
      width: 1050,
      height: 835,
      minWidth: 680,
      minHeight: 670,
      show: !check,
      backgroundColor: "#060b12",
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, done) => done(false));
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: "Review",
          submenu: [
            {
              label: "Choose a payment",
              click: () => win.loadFile(path.join(__dirname, "replay.html"), { hash: "examples" }),
            },
            {
              label: "Open Zingo PC test build",
              click: async () => {
                const answer = await dialog.showMessageBox(win, {
                  type: "warning",
                  buttons: ["Stay offline", "Open test build"],
                  defaultId: 0,
                  cancelId: 0,
                  message: "Open the full Zingo PC test build?",
                  detail:
                    "Zingo can contact network services. This unsigned trial uses a separate Windows profile. Only use test wallets. Never enter a real seed or use real funds.",
                });
                if (answer.response === 1) {
                  app.relaunch({ args: ["--desktop"] });
                  app.quit();
                }
              },
            },
            { type: "separator" },
            { role: "quit" },
          ],
        },
        { label: "View", submenu: [{ role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }] },
      ]),
    );
    await win.loadFile(path.join(__dirname, "replay.html"));
  });
  app.on("window-all-closed", () => app.quit());
}
