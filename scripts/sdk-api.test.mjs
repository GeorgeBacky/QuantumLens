import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./sdk-api.mjs", import.meta.url));
const manifest = {
  name: "@quantumlens/core",
  version: "1.0.0",
  type: "module",
  exports: {
    ".": { types: "./dist/index.d.ts", import: "./dist/index.js" },
    "./upgrades": { types: "./dist/upgrades.d.ts", import: "./dist/upgrades.js" },
  },
};
const index = `declare const value: { enabled: boolean };
export type Result = typeof value;
export declare function read(): Result;
`;
const upgrades = "export declare function compare(height: number, branch?: string): boolean;\n";

// Model both a build and its tarball. Never modify the workspace SDK or its reviewed files.
function fixture(t) {
  const parent = realpathSync(tmpdir());
  const cwd = mkdtempSync(join(parent, "quantumlens-api-"));
  t.after(() => {
    if (dirname(realpathSync(cwd)) === parent) rmSync(cwd, { recursive: true });
  });
  const core = join(cwd, "packages/core");
  const baseline = join(cwd, "tests/compatibility/typescript");
  mkdirSync(join(core, "dist"), { recursive: true });
  mkdirSync(join(cwd, "dist/sdk"), { recursive: true });

  function pack(overrides = {}) {
    const files = {
      "package.json": JSON.stringify(manifest),
      "dist/index.d.ts": index,
      "dist/index.js": "export function read() { return { enabled: true }; }",
      "dist/upgrades.d.ts": upgrades,
      "dist/upgrades.js": "export function compare(height, branch) { return true; }",
      ...overrides,
    };
    for (const [file, contents] of Object.entries(files)) writeFileSync(join(core, file), contents);
    cpSync(core, join(cwd, "package"), { recursive: true });
    execFileSync("tar", ["-czf", "dist/sdk/quantumlens-core-1.0.0.tgz", "package"], { cwd });
  }
  function run(args = [], ci = "") {
    const result = spawnSync(process.execPath, [script, ...args], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, CI: ci },
    });
    assert.ifError(result.error);
    return result;
  }
  pack();
  return { core, baseline, run, pack };
}

test("checks never create a baseline, and CI cannot accept changes", (t) => {
  const { baseline, run } = fixture(t);
  assert.match(run().stderr, /missing.*baseline/i);
  assert.match(run(["--update"], "true").stderr, /CI/);
  assert.match(run(["--udpate"]).stderr, /usage/i);
  assert.equal(existsSync(baseline), false);
});

test("both packed entrypoints are deterministic and fail closed on API drift", async (t) => {
  const { baseline, core, run, pack } = fixture(t);
  const update = run(["--update"]);
  assert.equal(update.status, 0, update.stderr);
  const original = readFileSync(join(baseline, "index.d.ts.txt"), "utf8");
  assert.doesNotMatch(original, /[\\\r]/);
  pack({ "dist/index.d.ts": `/** New docs */\r\n${index.replaceAll("\n", "\r\n")}` });
  const check = run([], "true");
  assert.equal(check.status, 0, check.stderr);

  const remapped = structuredClone(manifest);
  remapped.exports["."].default = "./dist/index.js";
  const mutations = [
    ["renamed function", "dist/index.d.ts", index.replace("read", "renamed"), /renamed/],
    ["inferred field", "dist/index.d.ts", index.replace("boolean", "string"), /enabled: string/],
    ["optional field", "dist/index.d.ts", index.replace("enabled", "enabled?"), /enabled\?:/],
    [
      "optional parameter",
      "dist/upgrades.d.ts",
      upgrades.replace("branch?", "branch"),
      /branch: string/,
    ],
    ["return type", "dist/upgrades.d.ts", upgrades.replace("boolean", "number"), /: number;/],
    ["runtime rename", "dist/index.js", "export function unexpected() {}", /unexpected/],
    ["runtime kind", "dist/upgrades.js", "export const compare = 0;", /"kind": "number"/],
    ["export condition", "package.json", JSON.stringify(remapped), /package\.json\.txt/],
    [
      "missing subpath",
      "package.json",
      JSON.stringify({ ...manifest, exports: { ".": manifest.exports["."] } }),
      /upgrades/,
    ],
    [
      "unchecked re-export",
      "dist/index.d.ts",
      'export * from "./hidden.js";',
      /additional declaration/,
    ],
  ];
  for (const [name, file, replacement, expected] of mutations) {
    await t.test(name, () => {
      pack({ [file]: replacement });
      const result = run();
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, expected);
    });
  }
  assert.equal(readFileSync(join(baseline, "index.d.ts.txt"), "utf8"), original);
  pack();
  writeFileSync(join(core, "dist/index.js"), "export const stale = true;");
  assert.match(run().stderr, /stale.*index.js/i);
  pack();
  const restored = run();
  assert.equal(restored.status, 0, restored.stderr);
});
