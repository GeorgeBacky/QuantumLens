import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { distributionLock, distributionManifest } from "./sdk-rust.mjs";

const source = readFileSync("crates/quantum-core/Cargo.toml", "utf8");
const lock = readFileSync("Cargo.lock", "utf8");

test("keep the local package private and preserve the library name in the rehearsal", () => {
  assert.match(source, /^publish = false$/m);
  const manifest = distributionManifest(source);
  assert.match(manifest, /^name = "quantumlens-core"$/m);
  assert.match(manifest, /\[lib\]\nname = "quantum_core"/);
  assert.match(manifest, /^publish = false$/m);
  assert.doesNotMatch(manifest, /^name = "quantum-core"$/m);
  assert.equal(
    distributionLock(lock).replace('name = "quantumlens-core"', 'name = "quantum-core"'),
    lock,
  );
});

test("reject ambiguous identity changes instead of guessing at a release manifest", () => {
  assert.throws(() => distributionManifest(source.replace("quantum-core", "other")));
  assert.throws(() => distributionManifest(source.replace("[lib]", "[example]")));
  assert.throws(() => distributionManifest(source.replace("publish = false", "publish = true")));
  assert.throws(() => distributionLock(lock + lock));
  assert.throws(() => distributionLock(""));
});
