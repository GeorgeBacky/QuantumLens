import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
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

export function run(command, ...args) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
