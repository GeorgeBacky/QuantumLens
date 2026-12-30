import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../", import.meta.url));

// Standard rustup on PATH or an optional per-user portable Windows toolchain.
const env = { ...process.env };
const local = env.LOCALAPPDATA && join(env.LOCALAPPDATA, "QuantumLens", "toolchain");
if (local && existsSync(join(local, "rustup", "settings.toml"))) {
  env.CARGO_HOME = join(local, "cargo");
  env.RUSTUP_HOME = join(local, "rustup");
  env.PATH = [join(local, "cargo/bin"), join(local, "mingw/bin"), env.PATH].join(delimiter);
}

function execute(command, args, environment) {
  const result = spawnSync(command, args, { cwd: root, env: environment, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

export function run(command, ...args) {
  execute(command, args, env);
}

// Panic locations from dependencies survive release builds and wasm-bindgen.
// Only change the distributable build. Keep native diagnostics unmodified.
export function buildWasm(...args) {
  const flags = env.CARGO_ENCODED_RUSTFLAGS
    ? env.CARGO_ENCODED_RUSTFLAGS.split("\x1f")
    : (env.RUSTFLAGS ?? "").split(/\s+/).filter(Boolean);
  // rustc applies the last matching prefix. A project can be inside HOME
  // and a CI job can put CARGO_HOME inside the project.
  const prefixes = [
    [homedir(), "/home-dir"],
    [resolve(root, env.CARGO_HOME || join(homedir(), ".cargo")), "/cargo-src"],
    [resolve(root), "/quantumlens"],
  ];
  for (const [from, to] of prefixes.sort(([a], [b]) => a.length - b.length)) {
    for (const prefix of new Set([from, from.replaceAll("\\", "/")])) {
      flags.push(`--remap-path-prefix=${prefix}=${to}`);
    }
  }
  execute("cargo", ["build", "--target", "wasm32-unknown-unknown", ...args], {
    ...env,
    CARGO_ENCODED_RUSTFLAGS: flags.join("\x1f"),
  });
}
