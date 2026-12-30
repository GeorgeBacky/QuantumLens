import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const sdk = resolve(here, "../../crates/quantum-core");
const revision = "56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d";

function once(text, before, after) {
  if (text.split(before).length !== 2)
    throw new Error("Review the pinned manifest before staging.");
  return text.replace(before, after);
}

export function nativeManifest(input) {
  const clean = input.replaceAll("\r\n", "\n");
  if (!clean.startsWith('[package]\nname = "quantum-core"\npublish = false\n'))
    throw new Error("Expected the source-only SDK.");
  const parts = clean.split("[target.'cfg(target_arch = \"wasm32\")'.dependencies]");
  if (parts.length !== 2) throw new Error("Review the native dependencies.");
  return once(
    once(parts[0], 'zcash_address = "0.15.1"', 'zcash_address = "=0.15.0"'),
    'zcash_protocol = "0.12.1"',
    'zcash_protocol = "=0.12.0"',
  );
}

export function walletManifest(text) {
  if (!text.includes('name = "rlz"') || text.includes("quantum-core"))
    throw new Error("Expected the unmodified rlz crate.");
  return once(
    text,
    "[dependencies]\n",
    '[dependencies]\nquantum-core = { path = "../quantum-core" }\n',
  );
}

export function adaptLockfile(text, source) {
  const version = source.match(/^version = "([0-9A-Za-z.-]+)"$/m)?.[1];
  if (!version || text.includes('"quantum-core"'))
    throw new Error("Review the SDK version and lockfile.");
  const split = text.split('[[package]]\nname = "rlz"\n');
  if (split.length !== 2) throw new Error("Expected one rlz package.");
  const entry = `[[package]]
name = "quantum-core"
version = "${version}"
dependencies = [
 "serde",
 "serde_json",
 "zcash_address",
 "zcash_protocol",
]

`;
  const start = '[[package]]\nname = "quick-error"';
  const rest = split[1].split("[[package]]");
  rest[0] = once(rest[0], ' "qrcode",\n', ' "qrcode",\n "quantum-core",\n');
  return `${once(split[0], start, entry + start)}[[package]]\nname = "rlz"\n${rest.join("[[package]]")}`;
}

async function prepare(destination, localSource) {
  if (!destination) throw new Error("Provide a new directory for the wallet checkout.");
  const upstream = localSource ? resolve(localSource) : "https://github.com/hhanh00/zkool2.git";
  const cwd = resolve(destination);
  // Never reset, patch or delete an existing user's checkout.
  await mkdir(cwd);
  const git = (...args) =>
    execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd, encoding: "utf8" });
  git("init", "--quiet");
  git("fetch", "--quiet", "--depth=1", "--no-tags", upstream, revision);
  git("checkout", "--quiet", "--detach", "FETCH_HEAD");
  if (git("rev-parse", "HEAD").trim() !== revision) throw new Error("Unexpected Zkool commit.");
  for (const name of ["native", "flutter"]) {
    const patch = join(here, `${name}.patch`);
    git("apply", "--check", "--unidiff-zero", patch);
    git("apply", "--unidiff-zero", patch);
  }
  const wallet = join(cwd, "rust/Cargo.toml");
  const lock = join(cwd, "Cargo.lock");
  const source = await readFile(join(sdk, "Cargo.toml"), "utf8");
  const copy = join(cwd, "quantum-core");
  await mkdir(copy);
  await mkdir(join(copy, "src"));
  for (const file of await readdir(join(sdk, "src"))) {
    if (!file.endsWith(".rs")) throw new Error("Review new SDK source paths.");
    await copyFile(join(sdk, "src", file), join(copy, "src", file));
  }
  for (const file of ["README.md", "LICENSE"]) await copyFile(join(sdk, file), join(copy, file));
  await writeFile(join(copy, "Cargo.toml"), nativeManifest(source));
  await writeFile(wallet, walletManifest(await readFile(wallet, "utf8")));
  await writeFile(lock, adaptLockfile(await readFile(lock, "utf8"), source));
  await copyFile(join(here, "quantumlens.rs"), join(cwd, "rust/src/pay/quantumlens.rs"));
  console.log(`Prepared Zkool ${revision}. Generate the Rust bridge before building the app.`);
}

if (import.meta.main) await prepare(process.argv[2], process.argv[3]);
