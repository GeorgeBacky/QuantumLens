import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { checkArchive, registryManifest, registryReadme } from "./registry.mjs";

const npm = JSON.parse(readFileSync("packages/core/package.json", "utf8"));
const rust = readFileSync("crates/quantum-core/Cargo.toml", "utf8");
const revision = "ab".repeat(20);

test("neither workspace SDK can be published directly", () => {
  assert.equal(npm.private, true);
  assert.match(rust, /^publish = false$/m);
});

test("the CLI accepts only one explicit registry and an exact alpha version", () => {
  for (const args of [
    [],
    ["both", npm.version],
    ["npm"],
    ["npm", "latest"],
    ["npm", "0.2.0"],
    ["crates", "0.2.0-beta.1"],
    ["npm", "0.2.0-alpha.01"],
    ["npm", "0.2.0-alpha.8+local"],
    ["npm", npm.version, "--publish"],
  ]) {
    const result = spawnSync(process.execPath, ["scripts/registry.mjs", ...args], {
      encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /usage|alpha version/i);
  }
});

test("npm staging preserves both imports and drops workspace tooling and publish hooks", () => {
  const prepare = (input, version = npm.version) =>
    JSON.parse(registryManifest("npm", version, revision, JSON.stringify(input)));
  const candidate = prepare({ ...npm, scripts: { postinstall: "unexpected" } });
  assert.equal(candidate.name, "@quantumlens/core");
  assert.equal(candidate.version, npm.version);
  assert.equal(candidate.publishConfig.tag, "alpha");
  assert.equal(candidate.publishConfig.access, "public");
  assert.equal(candidate.publishConfig.registry, "https://registry.npmjs.org/");
  assert.equal(candidate.repository.directory, "packages/core");
  assert.equal(candidate.gitHead, revision);
  assert.deepEqual(candidate.exports, npm.exports);
  assert.deepEqual(candidate.dependencies, npm.dependencies);
  for (const field of ["private", "scripts", "devDependencies"]) assert.ok(!(field in candidate));
  assert.throws(() => prepare(npm, "0.2.0-alpha.9999"));
  for (const change of [
    { name: "@other/core" },
    { private: false },
    { license: "UNLICENSED" },
    { files: [...npm.files, "private.txt"] },
  ])
    assert.throws(() => prepare({ ...npm, ...change }));
});

test("Cargo staging binds only the registry copy to crates.io with the original import", () => {
  const version = rust.match(/^version = "([^"]+)"$/m)[1];
  const prepare = (source, requested = version) =>
    registryManifest("crates", requested, revision, source);
  const candidate = prepare(rust);
  assert.match(candidate, /^name = "quantumlens-core"$/m);
  assert.match(candidate, /^publish = \["crates-io"\]$/m);
  assert.match(candidate, /\[lib\]\nname = "quantum_core"/);
  assert.ok(candidate.includes(revision));
  assert.throws(() => prepare(rust, "0.2.0-alpha.9999"));
  assert.throws(() => prepare(rust.replace("publish = false", "publish = true")));
  assert.throws(() => prepare(rust.replace("GeorgeBacky", "other")));
  assert.throws(() => prepare(rust.replace("MIT", "other")));
});

function temporaryDirectory(t) {
  const parent = realpathSync(tmpdir());
  const cwd = mkdtempSync(join(parent, "quantumlens-registry-"));
  t.after(() => {
    if (dirname(realpathSync(cwd)) === parent) rmSync(cwd, { recursive: true });
  });
  return cwd;
}

test("a dirty checkout cannot produce a release labeled with a clean revision", (t) => {
  const cwd = temporaryDirectory(t);
  execFileSync("git", ["init", "--quiet"], { cwd });
  writeFileSync(join(cwd, "unreviewed.txt"), "changed");
  const script = join(process.cwd(), "scripts/registry.mjs");
  const result = spawnSync(process.execPath, [script, "npm", npm.version], {
    cwd,
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /clean checkout/i);
});

test("registry documentation links to the reviewed revision with a pinned install command", () => {
  const js = registryReadme("packages/core", npm.version, revision);
  const crateVersion = rust.match(/^version = "([^"]+)"$/m)[1];
  const rs = registryReadme("crates/quantum-core", crateVersion, revision);
  assert.ok(js.includes(`npm install --save-exact @quantumlens/core@${npm.version}`));
  assert.ok(rs.includes(`quantumlens-core = "=${crateVersion}"`));
  for (const document of [js, rs]) {
    assert.doesNotMatch(document, /\]\((?!https:\/\/|#)/);
    assert.ok(document.includes(`/blob/${revision}/`));
    assert.doesNotMatch(document, /\/blob\/main\//);
  }
});

test("archive checks reject missing, extra, or stale files", (t) => {
  const cwd = temporaryDirectory(t);
  mkdirSync(join(cwd, "package"));
  writeFileSync(join(cwd, "package/LICENSE"), "license");
  const archive = join(cwd, "test.tgz");
  execFileSync("tar", ["-czf", archive, "package/LICENSE"], { cwd });
  const files = { LICENSE: Buffer.from("license") };
  checkArchive(archive, "package", files);
  assert.throws(() => checkArchive(archive, "package", {}));
  assert.throws(() => checkArchive(archive, "package", { ...files, README: Buffer.from("x") }));
  assert.throws(() => checkArchive(archive, "package", { LICENSE: Buffer.from("stale") }));
});
