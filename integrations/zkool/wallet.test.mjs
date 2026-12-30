import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { adaptLockfile, nativeManifest, walletManifest } from "./wallet.mjs";

const source = await readFile(
  new URL("../../crates/quantum-core/Cargo.toml", import.meta.url),
  "utf8",
);

test("use Zkool's locked protocol fork only in the throwaway native build", () => {
  const local = nativeManifest(source);
  assert.match(local, /publish = false/);
  assert.match(local, /zcash_address = "=0.15.0"/);
  assert.match(local, /zcash_protocol = "=0.12.0"/);
  assert.doesNotMatch(local, /wasm-bindgen/);
  assert.throws(() => nativeManifest(source.replace("0.12.1", "0.12.3")));
  assert.throws(() => nativeManifest(source.replace("publish = false", "publish = true")));
});

test("make the wallet use its local SDK once", () => {
  const doc = '[package]\nname = "rlz"\n[dependencies]\n';
  const after = walletManifest(doc);
  assert.match(after, /quantum-core = \{ path = "\.\.\/quantum-core" \}/);
  assert.throws(() => walletManifest(after));
  assert.throws(() => walletManifest(doc.replace("rlz", "other")));
});

test("update only the local entries in a pinned wallet lock", () => {
  const input =
    '[[package]]\nname = "quick-error"\n\n[[package]]\nname = "rlz"\nversion = "0.1.0"\ndependencies = [\n "qrcode",\n "rand 0.10.2",\n]\n';
  const after = adaptLockfile(input, source);
  assert.equal(after.match(/name = "quantum-core"/g).length, 1);
  assert.match(after, /"qrcode",\n "quantum-core",\n "rand 0.10.2"/);
  assert.throws(() => adaptLockfile(after, source));
  assert.throws(() => adaptLockfile(input.replace("rlz", "unrelated"), source));
});
