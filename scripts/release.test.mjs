import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import { buildManifest, checkManifest } from "./release.mjs";

const artifacts = {
  sdk: Buffer.from("synthetic archive"),
  offline: Buffer.from("offline example"),
};
const manifest = () => buildManifest(artifacts);

test("the release inventory names only the SDK and the exact offline download", () => {
  const contents = JSON.parse(manifest());
  const names = Object.keys(contents.sha256);
  assert.equal(names.length, 2);
  assert.ok(names.includes(`quantumlens-core-${contents.version}.tgz`));
  assert.equal(
    contents.sha256["QuantumLens.html"],
    createHash("sha256").update(artifacts.offline).digest("hex"),
  );
  assert.throws(() => buildManifest({ ...artifacts, sdk: Buffer.alloc(0) }), /empty/i);
  checkManifest(artifacts, manifest());
});

test("artifact or manifest changes fail before a release can be accepted", () => {
  const bytes = manifest();
  for (const name of ["offline", "sdk"]) {
    assert.throws(
      () => checkManifest({ ...artifacts, [name]: Buffer.from("changed") }, bytes),
      /mismatch/i,
    );
  }
  assert.throws(
    () => checkManifest(artifacts, Buffer.concat([bytes, Buffer.from(" ")])),
    /mismatch/i,
  );
});

test("a detached signature requires the independently pinned public key", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const other = generateKeyPairSync("ed25519");
  const bytes = manifest();
  const signature = sign(null, bytes, privateKey);
  checkManifest(artifacts, bytes, { publicKey, signature });
  for (const proof of [
    { publicKey, signature: Buffer.alloc(0) },
    { publicKey, signature: sign(null, Buffer.from("wrong manifest"), privateKey) },
    { publicKey: other.publicKey, signature },
    { publicKey: privateKey, signature },
    { publicKey, signature: undefined },
  ])
    assert.throws(() => checkManifest(artifacts, bytes, proof), /signature/i);
});
