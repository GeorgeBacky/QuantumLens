// Rehearse a candidate name without changing existing Cargo path dependencies.
// Never publish or contact a registry. The normal locked build populates the cache.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";

const stagedName = "quantumlens-core";
const localName = 'name = "quantum-core"';
const source = "crates/quantum-core";
export const rustInputs = [
  "README.md",
  "LICENSE",
  "examples/wallet.rs",
  "examples/recommend.rs",
  "src/address.rs",
  "src/lib.rs",
  "src/proposal.rs",
  "src/recommendation.rs",
  "src/review.rs",
  "src/wallet.rs",
];

function cargo(...args) {
  // Keep the toolchain wrapper's exit inside the child so cleanup also runs on errors.
  execFileSync(process.execPath, ["scripts/cargo.mjs", ...args], { stdio: "inherit" });
}

function replaceOnce(text, before, after) {
  if (text.split(before).length !== 2)
    throw new Error("Review the SDK package identity before continuing.");
  return text.replace(before, after);
}

export function distributionLock(text) {
  return replaceOnce(text, localName, `name = "${stagedName}"`);
}

export function distributionManifest(text) {
  const clean = text.replaceAll("\r\n", "\n");
  if (!clean.startsWith(`[package]\n${localName}\npublish = false\n`))
    throw new Error("The workspace crate must remain source-only.");
  return replaceOnce(distributionLock(clean), "[lib]", '[lib]\nname = "quantum_core"');
}

function check(work) {
  const stage = join(work, "stage");
  const target = resolve("target/sdk-compatibility");
  const manifest = distributionManifest(readFileSync(join(source, "Cargo.toml"), "utf8"));
  const version = manifest.match(/^version = "([0-9A-Za-z.-]+)"$/m)?.[1];
  if (!version) throw new Error("Missing SDK version");
  for (const file of rustInputs) {
    mkdirSync(dirname(join(stage, file)), { recursive: true });
    copyFileSync(join(source, file), join(stage, file));
  }
  writeFileSync(join(stage, "Cargo.toml"), manifest);
  const lock = distributionLock(readFileSync("Cargo.lock", "utf8"));
  writeFileSync(join(stage, "Cargo.lock"), lock);
  const flags = ["--offline", "--target-dir", target, "--manifest-path"];
  cargo("package", "--locked", ...flags, join(stage, "Cargo.toml"));

  // Cargo verifies and unpacks the archive here. Check a fresh consumer against
  // those bytes, not the workspace or the inputs used to assemble the archive.
  const unpacked = join(target, "package", `${stagedName}-${version}`);
  for (const file of rustInputs) {
    if (!readFileSync(join(source, file)).equals(readFileSync(join(unpacked, file))))
      throw new Error(`Packaged Rust source differs: ${file}`);
  }
  checkRustConsumer(unpacked, lock, target);
  console.log("The local distribution rehearsal passed. Publishing remains disabled.");
}

export function checkRustConsumer(unpacked, lock, target) {
  withTemporaryDirectory((work) => testConsumer(work, unpacked, lock, target));
}

function testConsumer(work, unpacked, lock, target) {
  const consumer = join(work, source);
  mkdirSync(join(consumer, "tests"), { recursive: true });
  mkdirSync(join(work, "tests/compatibility"), { recursive: true });
  for (const test of ["privacy_vectors.rs", "compatibility.rs"])
    copyFileSync(join(source, "tests", test), join(consumer, "tests", test));
  copyFileSync("tests/compatibility/privacy.json", join(work, "tests/compatibility/privacy.json"));
  const path = relative(consumer, unpacked).split(sep).join("/");
  writeFileSync(
    join(consumer, "Cargo.toml"),
    `[package]
name = "quantumlens-consumer"
version = "0.0.0"
edition = "2024"
publish = false

[dependencies]
quantumlens-core = { path = ${JSON.stringify(path)} }
serde_json = "1"
`,
  );
  writeFileSync(join(consumer, "Cargo.lock"), lock);
  cargo(
    "test",
    "--offline",
    "--target-dir",
    target,
    "--manifest-path",
    join(consumer, "Cargo.toml"),
  );
}

function withTemporaryDirectory(run) {
  const parent = realpathSync(tmpdir());
  const work = mkdtempSync(join(parent, "quantumlens-rust-"));
  try {
    run(work);
  } finally {
    if (dirname(realpathSync(work)) === parent) rmSync(work, { recursive: true });
  }
}

if (import.meta.main) withTemporaryDirectory(check);
