// Integration tests. Run after building the SDK and populating Cargo's source cache.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { packRegistry } from "./registry.mjs";

const npm = JSON.parse(readFileSync("packages/core/package.json", "utf8"));
const rust = readFileSync("crates/quantum-core/Cargo.toml", "utf8");
const crateVersion = rust.match(/^version = "([^"]+)"$/m)[1];
const revision = "ab".repeat(20);

for (const [target, version, extension] of [
  ["npm", npm.version, "tgz"],
  ["crates", crateVersion, "crate"],
]) {
  test(`${target} staging checks an actual alpha archive and inventories only that package`, (t) => {
    const parent = realpathSync(tmpdir());
    const work = mkdtempSync(join(parent, "quantumlens-pack-"));
    t.after(() => {
      if (dirname(realpathSync(work)) === parent) rmSync(work, { recursive: true });
    });
    const result = packRegistry(target, version, revision, work);
    const name = `quantumlens-core-${version}.${extension}`;
    const archive = join(result, name);
    assert.ok(existsSync(archive));
    const hash = createHash("sha256").update(readFileSync(archive)).digest("hex");
    assert.equal(readFileSync(join(result, "SHA256SUMS.txt"), "utf8"), `${hash}  ${name}\n`);
    const prefix = target === "npm" ? "package" : `quantumlens-core-${version}`;
    const read = (file) => execFileSync("tar", ["-xOf", archive, `${prefix}/${file}`]);
    assert.ok(read("LICENSE").equals(readFileSync("LICENSE")));
    assert.ok(
      read("THIRD_PARTY_NOTICES.txt").equals(readFileSync("packages/core/THIRD_PARTY_NOTICES.txt")),
    );
    assert.ok(read("README.md").includes(revision));
    if (target === "npm") {
      const pkg = JSON.parse(read("package.json"));
      assert.equal(pkg.gitHead, revision);
      assert.deepEqual(pkg.exports, npm.exports);
      assert.equal(pkg.private, undefined);
      assert.equal(pkg.scripts, undefined);
    } else {
      assert.ok(read("Cargo.toml.orig").equals(readFileSync(join(result, "Cargo.toml"))));
      assert.ok(read("Cargo.toml").includes(revision));
      assert.match(read("Cargo.toml").toString(), /\[lib\]\nname = "quantum_core"/);
      assert.ok(read("Cargo.lock").equals(readFileSync(join(result, "Cargo.lock"))));
    }
  });
}
