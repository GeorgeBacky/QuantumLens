import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";

// Keep all nonessential inherited variables and raw wallet output out of
// the app. A new report directory prevents accidental reuse of old results.
const [folder, digest, work, output, mode, ...extra] = process.argv.slice(2);
const probe = mode === "--preflight";
const denialOnly = mode === "--denial-only";
const source = process.env;
if (
  process.platform !== "win32" ||
  !output ||
  !/^[0-9a-f]{64}$/i.test(digest) ||
  !/^\/[A-Za-z0-9_./-]+$/.test(work) ||
  (!probe &&
    ((!denialOnly && mode !== "--interactive") || source.QUANTUMLENS_REGTEST_HELLO !== "1")) ||
  extra.length
)
  throw new Error(
    "Select a trusted Windows build, digest, Linux fixture path, fresh directory and explicit mode.",
  );
const root = realpathSync(folder);
// Older apps ignore --denial-only and would open the regular payment flow.
for (const name of ["entry.cjs", "preload.cjs", "session.cjs", "spend.cjs"]) {
  const built = readFileSync(join(root, "resources/app/hello", name));
  if (!built.equals(readFileSync(join(import.meta.dirname, name))))
    throw new Error("Rebuild the Electron trial with the current launcher.");
}
const addon = join(root, "resources/app/hello/native.node");
if (createHash("sha256").update(readFileSync(addon)).digest("hex") !== digest.toLowerCase())
  throw new Error("Unexpected native add-on");
const location = resolve(output);
mkdirSync(location);
const report = join(location, "result.json");
const env = {
  QUANTUMLENS_REGTEST_HELLO: "1",
  QL_REPORT: report,
  QL_DIGEST: digest.toLowerCase(),
  QL_FIXTURE: work,
  NO_PROXY: "*",
  RAYON_NUM_THREADS: "6",
};
for (const key of [
  "SystemRoot",
  "WINDIR",
  "TEMP",
  "TMP",
  "LOCALAPPDATA",
  "APPDATA",
  "USERPROFILE",
  "ProgramData",
])
  if (source[key]) env[key] = source[key];
env.PATH = join(source.SystemRoot, "System32");
const child = spawn(join(root, "electron.exe"), probe || denialOnly ? [mode] : [], {
  env,
  cwd: root,
  // SW_HIDE also suppresses the first BrowserWindow.show() on Windows.
  windowsHide: probe,
  stdio: "ignore",
});
const code = await new Promise((resolve) => {
  child.once("error", () => resolve(-1));
  child.once("close", resolve);
});
if (code !== 0)
  throw new Error("The trial did not complete. Check the stage report before continuing.");
const data = JSON.parse(readFileSync(report, "utf8"));
if (
  data.mode !== mode.slice(2) ||
  data.addon !== env.QL_DIGEST ||
  (probe
    ? data.stages.includes("prompt") || data.stages.at(-1) !== "preflight-passed"
    : denialOnly
      ? data.stages.slice(-4).join(" ") !== "prompt native-negative denied no-payment" ||
        data.stages.some((s) =>
          ["verified", "signing", "submitted", "mined", "confirmed"].includes(s),
        ) ||
        data.height !== 110 ||
        data.pending !== 0 ||
        data.peers !== 0
      : data.stages.slice(-6).join(" ") !== "prompt verified signing submitted mined confirmed" ||
        data.received !== 1)
)
  throw new Error("No matching completion record");
console.log(
  probe
    ? "Real review displayed without prompting or sending."
    : denialOnly
      ? "Windows Hello did not approve. Both local chains are unchanged."
      : "Windows Hello, signing, inclusion and receipt verified.",
);
