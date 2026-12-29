import { execFileSync } from "node:child_process";
import {
  constants,
  copyFileSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const commit = "fd14d635e531de5ea1aebf51dde06e0f7daa2a5a";
const upstream = "https://github.com/zingolabs/zingo-pc.git";
const here = import.meta.dirname;
const root = realpathSync(resolve(here, "../.."));

// Never patch a working wallet checkout. An optional local source is read-only.
export function prepare(destination, localSource) {
  const overrides = [
    "DIR",
    "COMMON_DIR",
    "WORK_TREE",
    "INDEX_FILE",
    "OBJECT_DIRECTORY",
    "NAMESPACE",
    "QUARANTINE_PATH",
  ];
  if (overrides.some((name) => process.env[`GIT_${name}`] !== undefined))
    throw new Error("Run the trial outside a Git hook without inherited Git paths.");
  const requested = resolve(destination);
  const target = join(realpathSync(dirname(requested)), basename(requested));
  const path = relative(root, target);
  if (!isAbsolute(path) && !path.startsWith(`..${sep}`) && path !== "..")
    throw new Error("Choose a new directory outside the QuantumLens checkout.");
  const source = localSource ? realpathSync(localSource) : upstream;
  mkdirSync(target);
  function git(...args) {
    return execFileSync("git", ["-c", "core.autocrlf=false", ...args], {
      cwd: target,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    }).trim();
  }
  git("init", "--quiet");
  git("config", "core.autocrlf", "false");
  git("config", "core.eol", "lf");
  try {
    git("fetch", "--quiet", "--no-tags", "--depth=1", "--no-recurse-submodules", source, commit);
    if (git("rev-parse", "FETCH_HEAD") !== commit) throw new Error("Unexpected revision");
  } catch {
    throw new Error(`Could not fetch the pinned Zingo PC commit ${commit}.`);
  }
  git("checkout", "--quiet", "--detach", commit);
  git("apply", "--check", join(here, "desktop.patch"));
  git("apply", join(here, "desktop.patch"));

  const wallet = join(target, "native");
  const core = join(root, "crates/quantum-core");
  const native = join(wallet, "quantum-core");
  // Native builds do not need the browser-only wasm-bindgen dependency.
  const manifest = readFileSync(join(core, "Cargo.toml"), "utf8");
  const wasm = manifest.indexOf(`[target.'cfg(target_arch = "wasm32")'.dependencies]`);
  if (wasm < 0 || manifest.slice(wasm).includes("\n["))
    throw new Error("Review native dependencies after the SDK manifest change.");
  mkdirSync(join(native, "src"), { recursive: true });
  copyFileSync(join(core, "LICENSE"), join(native, "LICENSE"));
  writeFileSync(join(native, "Cargo.toml"), `${manifest.slice(0, wasm).trimEnd()}\n`);
  for (const file of [
    "lib.rs",
    "proposal.rs",
    "address.rs",
    "review.rs",
    "wallet.rs",
    "recommendation.rs",
  ])
    copyFileSync(join(core, "src", file), join(native, "src", file));

  const sourceDir = join(wallet, "src");
  mkdirSync(join(sourceDir, "quantumlens"));
  copyFileSync(join(here, "../zingo/quantumlens.rs"), join(sourceDir, "quantumlens.rs"));
  copyFileSync(
    join(here, "../zingo/proposal_tests.rs"),
    join(sourceDir, "quantumlens/proposal_tests.rs"),
  );

  const files = [
    "native/src/quantumlens_compare.rs",
    "native/src/quantumlens_pc.rs",
    "native/src/quantumlens_pc_tests.rs",
    "scripts/quantumlens-ipc.test.js",
    "src/components/send/components/QuantumLensCompare.module.css",
    "src/components/send/components/QuantumLensCompare.test.tsx",
    "src/components/send/components/QuantumLensCompare.tsx",
    "src/components/send/components/QuantumLensReview.module.css",
    "src/components/send/components/QuantumLensReview.test.tsx",
    "src/components/send/components/QuantumLensReview.tsx",
    "src/components/send/quantumLens.test.ts",
    "src/components/send/quantumLens.ts",
    "src/components/send/useQuantumLens.ts",
    "src/rpc/quantumLensSend.test.ts",
  ];
  for (const file of files) {
    copyFileSync(join(here, "overlay", file), join(target, file), constants.COPYFILE_EXCL);
  }
  git("diff", "--check");
  console.log(`Prepared the private Zingo PC trial at ${commit}. No wallet has been opened.`);
}

if (import.meta.main) {
  const [destination, source, ...rest] = process.argv.slice(2);
  if (!destination || rest.length)
    throw new Error(
      "Usage: node integrations/zingo-pc/prepare.mjs <new-directory> [local-zingo-pc]",
    );
  prepare(destination, source);
}
