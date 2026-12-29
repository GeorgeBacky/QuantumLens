import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const require = createRequire(new URL("../../../apps/web/package.json", import.meta.url));
const { build } = require("esbuild");
const folder = import.meta.dirname;
const samples = JSON.parse(readFileSync(join(folder, "../regtest/results.json"), "utf8"));
const comparison = JSON.parse(
  readFileSync(join(folder, "../regtest/comparisons.json"), "utf8"),
).find((row) => row.network === "NU8" && row.case === "same-recipient");
samples.sort((a, b) => b.branch.localeCompare(a.branch));

function install(samples, comparison) {
  const index = /^#[0-5]$/.test(location.hash) ? Number(location.hash.slice(1)) : 0;
  window.replay = { samples, index };
  const { privacy, fee } = samples[index];
  const canCompare = samples[index].branch === "42e13092" && samples[index].case === "transparent";
  if (canCompare && location.hash !== "#examples") {
    document.getElementById("note").textContent =
      "Offline replay  ·  Compare with u1demo only  ·  Sending disabled";
  }
  window.electronAPI = {
    native: {
      send: async (raw) => {
        const request = JSON.parse(raw);
        if (
          canCompare &&
          request.kind === "quantumlens-compare" &&
          request.reviewId === "fixture-01" &&
          request.address === "u1demo"
        ) {
          const { decision, recommendedIndex, alternative } = comparison;
          return JSON.stringify({
            decision,
            recommendedIndex,
            fee: alternative.fee,
            privacy: {
              ...privacy,
              sender: alternative.sender,
              recipients: [{ address: alternative.recipient, amount: alternative.amount }],
            },
          });
        }
        if (request.kind !== "quantumlens-preview") throw new Error("Read-only preview");
        return JSON.stringify({ fee, privacy, reviewId: "fixture-01" });
      },
      parse_address: async (addr) =>
        JSON.stringify({
          status: "success",
          chain_name: "main",
          address_kind: addr.startsWith("tm") ? "transparent" : "unified",
          receivers_available: addr.startsWith("tm") ? [] : ["orchard"],
        }),
    },
    ipcRenderer: {
      invoke: async (channel) => {
        if (channel === "spend:authorize")
          document.getElementById("note").textContent =
            "Offline replay  ·  No transaction was sent";
        return false;
      },
      on: () => () => {},
    },
    fs: {},
    clipboard: { writeText: () => {} },
    shell: {},
    isFlatpak: false,
    isSandboxed: true,
  };
}

export async function replay(desktop, output) {
  const { outputFiles } = await build({
    absWorkingDir: desktop,
    stdin: {
      contents: readFileSync(join(folder, "replay.tsx"), "utf8"),
      loader: "tsx",
      resolveDir: desktop,
    },
    bundle: true,
    define: { "process.env.NODE_ENV": '"production"', "process.env.PUBLIC_URL": '""' },
    minify: true,
    write: false,
    outdir: "sample",
    loader: Object.fromEntries(
      [".woff2", ".ttf", ".woff", ".png", ".svg", ".webp", ".jpg", ".gif"].map((key) => [
        key,
        "dataurl",
      ]),
    ),
  });
  const text = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text;
  const boot = `(${install.toString()})(${JSON.stringify(samples)},${JSON.stringify(comparison)});`;
  const js = (boot + text(".js")).replaceAll(/<\/script/gi, "<\\/script");
  writeFileSync(
    output,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';font-src data:;img-src data:;connect-src 'none';form-action 'none';base-uri 'none'"><title>Zingo PC Review · Offline regtest replay</title><style>${text(".css")}
 body{background:radial-gradient(ellipse at 38% 20%,#112a4b,#050c1b 80%)}
 #note{position:fixed;top:10px;display:block;padding:5px 14px;border:1px solid #223958;border-radius:20px;background:#0d1a2c;pointer-events:none;left:50%;z-index:1010;transform:translateX(-50%);color:#c8daf2;font:500 13px/1.5 system-ui;min-width:max-content}
 main{max-width:570px;padding:40px 24px;margin:auto}#root{height:100vh;overflow:auto;display:flex;align-items:center}
 main small{color:#8babe1;font-size:14px}main p{color:#aac9eb;font-size:16px;line-height:1.55}.samples{display:grid;gap:10px;margin-top:24px}
 .samples button{display:grid;grid-template-columns:66px 1fr auto;border:1px solid #26456b;border-radius:12px;background:#102441;padding:12px;text-align:left;color:#c4def9;font:500 15px/1.5 system-ui;cursor:pointer}
 .samples button:hover{background:#1b3d60}.samples strong{color:#72dfbd}
 @media(max-height:740px), (max-width:460px){#note{font-size:10px;top:0;padding:0 5px}}
 </style></head><body><div id="note">Offline replay &nbsp; · &nbsp; Sending disabled &nbsp; · &nbsp; Cancel to switch examples</div>
 <div id="root"></div><script>${js}</script></body></html>`,
  );
}
if (import.meta.main) await replay(resolve(process.argv[2]), resolve(process.argv[3]));
