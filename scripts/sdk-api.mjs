// After packing, run node scripts/sdk-api.mjs. For a deliberate API change,
// regenerate locally with node scripts/sdk-api.mjs --update and review the diff.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const core = "packages/core";
const baseline = "tests/compatibility/typescript";
const entries = { ".": "index", "./upgrades": "upgrades" };

function declarations(file, source) {
  // Keep the entire emit, including non-exported declarations behind z.infer,
  // mapped types and overloads. Comments and checkout line endings are incidental.
  const parsed = ts.createSourceFile(file, source.replaceAll("\r\n", "\n"), ts.ScriptTarget.Latest);
  if (parsed.parseDiagnostics.length) throw new Error(`Invalid declarations in ${file}.`);
  const refs = ts.preProcessFile(source);
  if (
    refs.referencedFiles.length ||
    refs.importedFiles.some(({ fileName }) => /^(?:[./\\]|\w+:)/.test(fileName))
  ) {
    throw new Error(`Review additional declaration files referenced by ${file} before updating.`);
  }
  const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
  return printer.printFile(parsed);
}

function runtime(namespace) {
  return Object.fromEntries(
    Object.keys(namespace)
      .sort()
      .map((name) => {
        const value = namespace[name];
        const kind = typeof value;
        return [name, kind === "function" ? { kind, arity: value.length } : { kind, value }];
      }),
  );
}

function metadata({
  name,
  type,
  exports,
  main,
  module,
  types,
  typings,
  typesVersions,
  dependencies,
}) {
  // Conditional export order affects resolution. The dependency pin matters
  // because consumers use Zod to infer some public types.
  return { name, type, exports, main, module, types, typings, typesVersions, dependencies };
}

async function snapshot() {
  const local = JSON.parse(readFileSync(join(core, "package.json"), "utf8"));
  const archive = `dist/sdk/quantumlens-core-${local.version}.tgz`;
  if (!existsSync(archive)) throw new Error(`Missing SDK archive ${archive}. Pack the SDK first.`);
  // Read only individual members to stdout. Never extract archive paths to disk.
  const read = (file) =>
    execFileSync("tar", ["-xOf", archive, `package/${file}`], { encoding: "utf8" });
  const manifest = JSON.parse(read("package.json"));
  const api = metadata(manifest);
  if (
    manifest.version !== local.version ||
    JSON.stringify(api) !== JSON.stringify(metadata(local))
  ) {
    throw new Error("Stale SDK archive for package.json. Repack the SDK.");
  }
  if (api.name !== "@quantumlens/core" || api.type !== "module") {
    throw new Error("Expected the @quantumlens/core ESM package.");
  }
  const keys = Object.keys(api.exports ?? {});
  if (
    keys.length !== Object.keys(entries).length ||
    keys.some((key) => !Object.hasOwn(entries, key))
  ) {
    throw new Error("Expected exactly the . and ./upgrades entrypoints. Review the export map.");
  }

  // Resolve the public specifiers from a fresh consumer, with the installed
  // workspace dependency available to the packed SDK. No install or network.
  const parent = realpathSync(core);
  const consumer = mkdtempSync(join(parent, ".sdk-api-"));
  const sdk = join(consumer, "node_modules/@quantumlens/core");
  try {
    mkdirSync(join(sdk, "dist"), { recursive: true });
    writeFileSync(join(sdk, "package.json"), JSON.stringify(manifest));
    const files = {};
    for (const [key, name] of Object.entries(entries)) {
      const entry = api.exports[key];
      for (const condition of ["types", "import"]) {
        const path = entry[condition];
        const extension = condition === "types" ? ".d.ts" : ".js";
        if (!/^\.\/dist\/[\w-]+(?:\.d\.ts|\.js)$/.test(path) || !path.endsWith(extension)) {
          throw new Error(`Invalid ${key} ${condition} export. Review the export map.`);
        }
        const file = path.slice(2);
        const source = read(file);
        if (source !== readFileSync(join(core, file), "utf8")) {
          throw new Error(`Stale SDK archive for ${file}. Repack the SDK.`);
        }
        writeFileSync(join(sdk, file), source);
        if (condition === "types") files[`${name}.d.ts.txt`] = declarations(file, source);
      }
    }

    const probe = join(consumer, "probe.mjs");
    writeFileSync(
      probe,
      [
        'export * as root from "@quantumlens/core";',
        'export * as upgrades from "@quantumlens/core/upgrades";',
      ].join("\n"),
    );
    const { root, upgrades } = await import(pathToFileURL(probe));
    api.runtime = {
      "@quantumlens/core": runtime(root),
      "@quantumlens/core/upgrades": runtime(upgrades),
    };
    files["package.json.txt"] = `${JSON.stringify(api, null, 2)}\n`;
    return files;
  } finally {
    if (dirname(realpathSync(consumer)) === parent) rmSync(consumer, { recursive: true });
  }
}

async function main(args) {
  const update = args.length === 1 && args[0] === "--update";
  if (args.length && !update) throw new Error("Usage: node scripts/sdk-api.mjs [--update]");
  if (update && process.env.CI) throw new Error("Cannot update reviewed SDK baselines in CI.");
  const files = await snapshot();
  if (update) mkdirSync(baseline, { recursive: true });
  const changes = [];
  for (const [name, contents] of Object.entries(files)) {
    const path = join(baseline, name);
    if (update) {
      writeFileSync(path, contents);
      continue;
    }
    if (!existsSync(path)) throw new Error(`Missing SDK baseline ${path}.`);
    const expected = readFileSync(path, "utf8").replaceAll("\r\n", "\n").split("\n");
    const actual = contents.split("\n");
    for (let i = 0; i < Math.max(expected.length, actual.length); i++) {
      if (expected[i] === actual[i]) continue;
      const context = expected.slice(Math.max(0, i - 2), i);
      changes.push(
        [
          `${name}:${i + 1}`,
          ...context,
          `- ${expected[i] ?? "<end>"}`,
          `+ ${actual[i] ?? "<end>"}`,
        ].join("\n"),
      );
      break;
    }
  }
  if (changes.length)
    throw new Error(`SDK API changed. Review the public contract.\n${changes.join("\n")}`);
  console.log(
    update
      ? `Review the diff in ${baseline}.`
      : "Both packed SDK entrypoints match the reviewed API.",
  );
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
