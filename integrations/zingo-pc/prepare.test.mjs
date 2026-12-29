import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { prepare } from "./prepare.mjs";

test("never writes into an existing checkout or inside QuantumLens", () => {
  const existing = mkdtempSync(join(tmpdir(), "zingo-pc-existing-"));
  assert.throws(() => prepare(existing), /exist/i);
  assert.deepEqual(readdirSync(existing), []);
  assert.throws(() => prepare(join(import.meta.dirname, "nested")), /outside/);
});

test("a local repository without the pinned commit is never patched", () => {
  const parent = mkdtempSync(join(tmpdir(), "zingo-pc-source-"));
  const target = join(parent, "trial");
  execFileSync("git", ["init", "--quiet", parent]);
  assert.throws(() => prepare(target, parent), /pinned/);
  assert.equal(existsSync(join(target, "native")), false);
});

test("inherited Git paths cannot redirect a wallet build", () => {
  const parent = mkdtempSync(join(tmpdir(), "zingo-pc-inherited-"));
  assert.throws(
    () =>
      execFileSync(
        process.execPath,
        [join(import.meta.dirname, "prepare.mjs"), join(parent, "trial"), parent],
        {
          env: { ...process.env, GIT_WORK_TREE: parent },
          stdio: "pipe",
        },
      ),
    /inherited Git/i,
  );
  assert.deepEqual(readdirSync(parent), []);
});
