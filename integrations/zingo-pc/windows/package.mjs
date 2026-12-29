// Build an unsigned, unpacked review client in a throwaway Zingo PC checkout.
// No certificate discovery, signing hooks, installers, protocol handlers or publishing.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { replay } from "./replay.mjs";

const [checkout, modules, archives, destination] = process.argv.slice(2);
if (!destination || process.platform !== "win32" || process.arch !== "x64")
  throw new Error(
    "Run on Windows x64 with a prepared checkout, MSVC folder, download folder and new output directory.",
  );
const pc = realpathSync(checkout),
  out = resolve(destination),
  binaries = realpathSync(modules),
  cache = realpathSync(archives);
const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const run = (bin, args) =>
  execFileSync(bin, args, {
    cwd: pc,
    stdio: "inherit",
    windowsHide: true,
    env: {
      ...process.env,
      CI: "true",
      NODE_ENV: "production",
      GENERATE_SOURCEMAP: "false",
      SWAPKIT_API_KEY: "",
      CSC_IDENTITY_AUTO_DISCOVERY: "false",
    },
  });
const node = (...args) => run(process.execPath, args);
const pin = execFileSync("git", ["rev-parse", "HEAD"], { cwd: pc, encoding: "utf8" }).trim();
if (
  pin !== "fd14d635e531de5ea1aebf51dde06e0f7daa2a5a" ||
  !existsSync(join(pc, "native/src/quantumlens_pc.rs"))
)
  throw new Error("Use the pinned desktop trial.");
if (readdirSync(pc).some((f) => /^\.env($|\.)/.test(f) && f !== ".env.example"))
  throw new Error("Use a checkout without environment files.");
const require = createRequire(join(pc, "package.json"));
const { peArch } = require("./scripts/pe-arch.js");
const version = require("electron/package.json").version;
const zipname = `electron-v${version}-win32-x64.zip`;
const zip = join(cache, zipname),
  keytar = join(cache, "keytar.tar.gz");
if (
  hash(zip) !== require("electron/checksums.json")[zipname] ||
  hash(keytar) !== "f00156103976f77847f9ff96ca96c3facac2b4527edf41dfee5d50be39736459"
)
  throw new Error("Review archive checksum mismatch.");
const addon = join(binaries, "native.node");
if (peArch(addon) !== "x64" || !existsSync(join(binaries, "vcruntime140.dll")))
  throw new Error("Missing MSVC x64 module or runtime.");
mkdirSync(out);
const electronDist = join(out, "runtime");
mkdirSync(electronDist);
run("tar.exe", ["-xf", zip, "-C", electronDist]);
run("tar.exe", ["-xf", keytar, "-C", join(pc, "node_modules/keytar"), "build/Release/keytar.node"]);
if (peArch(join(pc, "node_modules/keytar/build/Release/keytar.node")) !== "x64")
  throw new Error("Keytar architecture mismatch.");
const crt = join(pc, "resources/vcruntime");
mkdirSync(crt, { recursive: true });
for (const f of ["vcruntime140.dll", "vcruntime140_1.dll"]) {
  if (existsSync(join(binaries, f))) copyFileSync(join(binaries, f), join(crt, f));
}
copyFileSync(addon, join(pc, "src/native.node"));
copyFileSync(join(pc, "src/swap/swapKitSecrets.copy.ts"), join(pc, "src/swap/swapKitSecrets.ts"));
node("scripts/stage-ses.js");
node("--max-old-space-size=6144", "scripts/build.js");
node("scripts/check-win-arch.js", "--arch", "x64");
run("git", ["diff", "--exit-code", "--", "lavamoat/webpack/policy.json"]);
const build = join(pc, "build");
if (hash(join(build, "native.node")) !== hash(addon)) throw new Error("Native module changed.");
await replay(pc, join(build, "replay.html"));
copyFileSync(join(import.meta.dirname, "entry.cjs"), join(build, "entry.cjs"));
const main = join(build, "electron.js");
let source = readFileSync(main, "utf8");
function change(from, to) {
  const next = source.replace(from, to);
  if (next === source) throw new Error("Recheck the Windows review packaging against upstream.");
  source = next;
}
change(
  / {2}\/\/ Register zcash: protocol handler at runtime\.[\s\S]*? {2}\/\/ Before a wallet opens/,
  "  // Before a wallet opens",
);
change(
  'const KEYTAR_SERVICE = "Zingo PC";',
  'const KEYTAR_SERVICE = "QuantumLens Zingo PC Review";',
);
change(
  "const mainWindow = new BrowserWindow({",
  'const mainWindow = new BrowserWindow({\n    show: !process.argv.includes("--self-check"),',
);
change("    width: 1350,", '    title: "Zingo PC Review · Test wallets only",\n    width: 1350,');
change(
  '  const ignore = process.platform !== "darwin";',
  '  mainWindow.on("page-title-updated", event => event.preventDefault());\n  const ignore = process.platform !== "darwin";',
);
change(
  "      _mainNative = require(_nativePath);",
  `      const module = require(_nativePath);
      if (!module.set_wallet_base_dir(app.getPath("userData"))) throw new Error("Review profile unavailable");
      _mainNative = module;`,
);
if (source.includes("app.setAsDefaultProtocolClient("))
  throw new Error("The review build cannot register URI handlers.");
writeFileSync(main, source);
const pkg = join(pc, "package.json");
const original = readFileSync(pkg);
const manifest = JSON.parse(original);
manifest.productName = "Zingo PC Review";
manifest.name = "quantumlens-zingo-pc-review";
manifest.main = "build/entry.cjs";
manifest.build = {
  appId: "org.quantumlens.review.zingopc",
  productName: manifest.productName,
  electronVersion: version,
  electronDist,
  asar: true,
  files: ["build/**/*", "node_modules/**/*"],
  asarUnpack: ["build/native.node", "node_modules/keytar/**/*.node"],
  directories: { output: join(out, "package") },
  npmRebuild: false,
  buildDependenciesFromSource: false,
  win: {
    signAndEditExecutable: false,
    extraFiles: [
      { from: "resources/vcruntime", to: ".", filter: ["vcruntime140.dll", "vcruntime140_1.dll"] },
    ],
  },
  publish: null,
};
try {
  writeFileSync(pkg, JSON.stringify(manifest, null, 2));
  node("node_modules/electron-builder/cli.js", "--win", "--x64", "--dir", "--publish", "never");
} finally {
  writeFileSync(pkg, original);
}
const app = join(out, "package/win-unpacked");
const exe = join(app, "Zingo PC Review.exe");
if (
  peArch(exe) !== "x64" ||
  hash(join(app, "resources/app.asar.unpacked/build/native.node")) !== hash(addon) ||
  !existsSync(
    join(app, "resources/app.asar.unpacked/node_modules/keytar/build/Release/keytar.node"),
  )
)
  throw new Error("Incomplete package.");
copyFileSync(join(pc, "LICENSE"), join(app, "LICENSE-ZingoLabs.txt"));
copyFileSync(join(pc, "native/quantum-core/LICENSE"), join(app, "LICENSE-QuantumLens.txt"));
console.log("Prepared private Windows review client. Run both self-checks before archiving.");
