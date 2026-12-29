const { contextBridge, ipcRenderer } = require("electron");
const invoke = (method, argument) => ipcRenderer.invoke("ql:regtest", method, argument);
contextBridge.exposeInMainWorld("electronAPI", {
  native: {
    send: (raw) => invoke("preview", raw),
    parse_address: (address) => invoke("parse", address),
    stop_sync: () => invoke("stop"),
    poll_sync: () => invoke("poll"),
    confirm: (raw) => invoke("confirm", raw),
  },
  ipcRenderer: {
    invoke: (channel, id) => {
      if (channel === "spend:authorize") return invoke("authorize", id);
      if (channel === "spend:cancel-review") return invoke("cancel", id);
      return Promise.reject(new Error("Unsupported regtest action"));
    },
    on: () => () => {},
  },
  isSandboxed: true,
  clipboard: { writeText: () => {} },
  shell: {},
  fs: {},
  isFlatpak: false,
});
contextBridge.exposeInMainWorld("regtest", {
  denialOnly: process.argv.includes("--denial-only"),
  start: () => invoke("start"),
  onStage: (fn) => {
    ipcRenderer.on("ql:status", (_event, stage) => fn(stage));
  },
});
