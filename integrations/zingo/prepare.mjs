import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const commit = "4f38ffdbd2fd127bb693582b0df5ca66e5b6e74c";
const upstream = "https://github.com/zingolabs/zingolib.git";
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
    throw new Error(`Could not fetch the pinned Zingolib commit ${commit}.`);
  }
  git("checkout", "--quiet", "--detach", commit);
  git("apply", "--check", join(here, "cli.patch"));
  git("apply", join(here, "cli.patch"));

  const cli = join(target, "bin/cli");
  const core = join(root, "crates/quantum-core");
  const native = join(cli, "quantum-core");
  // Keep the upstream dependency lock intact. Only omit the wasm32 dependency
  // table, since this native CLI cannot use the browser's wasm-bindgen pin.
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

  const commands = join(cli, "src/commands");
  mkdirSync(join(commands, "quantumlens"));
  copyFileSync(join(here, "quantumlens.rs"), join(commands, "quantumlens.rs"));
  for (const file of ["proposal_tests.rs", "cli_tests.rs"])
    copyFileSync(join(here, file), join(commands, "quantumlens", file));
  git("diff", "--check");
  console.log(
    `Prepared Zingo CLI at ${commit}. Enable the quantumlens feature for the local trial.`,
  );
}

if (import.meta.main) {
  const [destination, source, ...rest] = process.argv.slice(2);
  if (!destination || rest.length)
    throw new Error("Usage: node integrations/zingo/prepare.mjs <new-directory> [local-zingolib]");
  prepare(destination, source);
}
