import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";

// Keep all nonessential inherited variables and raw wallet output out of
// the app. A new report directory prevents accidental reuse of old results.
const [folder, digest, work, output, mode, ...extra] = process.argv.slice(2);
const probe = mode === "--preflight";
const source = process.env;
if (
  process.platform !== "win32" ||
  !output ||
  !/^[0-9a-f]{64}$/i.test(digest) ||
  !/^\/[A-Za-z0-9_./-]+$/.test(work) ||
  (!probe && (mode !== "--interactive" || source.QUANTUMLENS_REGTEST_HELLO !== "1")) ||
  extra.length
)
  throw new Error(
    "Select a trusted Windows build, digest, Linux fixture path, fresh directory and explicit mode.",
  );
const root = realpathSync(folder);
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
const child = spawn(join(root, "electron.exe"), probe ? ["--preflight"] : [], {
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
  data.mode !== (probe ? "preflight" : "interactive") ||
  data.addon !== env.QL_DIGEST ||
  data.stages.at(-1) !== (probe ? "preflight-passed" : "confirmed") ||
  (probe
    ? data.stages.includes("prompt")
    : !data.stages.includes("verified") || data.received !== 1)
)
  throw new Error("No matching completion record");
console.log(
  probe
    ? "Real review displayed without prompting or sending."
    : "Windows Hello, signing, inclusion and receipt verified.",
);
