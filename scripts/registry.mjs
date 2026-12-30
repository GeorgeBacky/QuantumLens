// Prepare one registry artifact. This script has no login or publish command.
import { execFileSync, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import {
  checkRustConsumer,
  distributionLock,
  distributionManifest,
  rustInputs,
} from "./sdk-rust.mjs";

const repository = "https://github.com/GeorgeBacky/QuantumLens";
const npmFiles = [
  "dist/index.d.ts",
  "dist/index.js",
  "dist/upgrades.d.ts",
  "dist/upgrades.js",
  "examples/example.qlens.json",
  "examples/migration.mjs",
  "examples/pools.mjs",
  "examples/preview.mjs",
  "examples/recommend.mjs",
  "examples/review.mjs",
  "examples/wallet.mjs",
  "examples/wallet-preview.mjs",
  "CHANGELOG.md",
  "THIRD_PARTY_NOTICES.txt",
];

function requireAlpha(target, version) {
  if (!["npm", "crates"].includes(target) || !/^0\.2\.0-alpha\.(0|[1-9]\d*)$/.test(version))
    throw new Error("Usage: node scripts/registry.mjs <npm|crates> <0.2.0-alpha.N>");
}

export function registryManifest(target, version, revision, source) {
  requireAlpha(target, version);
  if (!/^[0-9a-f]{40}$/.test(revision)) throw new Error("Expected a complete source revision.");
  if (target === "npm") {
    const pkg = JSON.parse(source);
    if (
      pkg.private !== true ||
      pkg.name !== "@quantumlens/core" ||
      pkg.version !== version ||
      pkg.license !== "MIT" ||
      pkg.type !== "module" ||
      JSON.stringify(pkg.files) !== JSON.stringify(npmFiles)
    )
      throw new Error("Review the npm package identity, version and file list.");
    // Keep only consumer metadata. Never inherit lifecycle scripts or registry settings.
    const { name, license, description, type, exports, dependencies, files } = pkg;
    const release = {
      name,
      version,
      license,
      description,
      type,
      exports,
      dependencies,
      files,
      repository: { type: "git", url: `git+${repository}.git`, directory: "packages/core" },
      gitHead: revision,
      publishConfig: {
        registry: "https://registry.npmjs.org/",
        access: "public",
        tag: "alpha",
      },
    };
    return `${JSON.stringify(release, null, 2)}\n`;
  }
  const manifest = distributionManifest(source);
  const lines = manifest.split("\n[", 1)[0].split("\n");
  if (
    !lines.includes(`version = "${version}"`) ||
    !lines.includes('license = "MIT"') ||
    !lines.includes(`repository = "${repository}"`) ||
    !manifest.includes('"README.md", "LICENSE"]')
  )
    throw new Error("Review the Rust package identity, version and file list.");
  return (
    manifest
      .replace("publish = false", 'publish = ["crates-io"]')
      .replace('"README.md", "LICENSE"]', '"README.md", "LICENSE", "THIRD_PARTY_NOTICES.txt"]') +
    `\n[package.metadata.quantumlens]\nrevision = "${revision}"\ndirectory = "crates/quantum-core"\n\n[workspace]\n`
  );
}

export function registryReadme(directory, version, revision) {
  const source = readFileSync(join(directory, "README.md"), "utf8");
  const pin =
    directory === "packages/core"
      ? `@quantumlens/core@${version}`
      : `quantumlens-core = "=${version}"`;
  if (!source.includes(pin)) throw new Error("Update the registry install instructions.");
  const base = `${repository}/blob/${revision}`;
  return source
    .replaceAll(`${repository}/blob/main`, base)
    .replace(/\]\((?!https:\/\/|#)([^)]+)\)/g, (_, file) => {
      if (!/^[\w./-]+$/.test(file) || file.includes("..") || !existsSync(join(directory, file)))
        throw new Error(`Review README link: ${file}`);
      return `](${base}/${directory}/${file})`;
    });
}

export function checkArchive(archive, prefix, files) {
  const members = execFileSync("tar", ["-tf", archive], { encoding: "utf8" })
    .trimEnd()
    .split(/\r?\n/);
  const expected = Object.keys(files).map((file) => `${prefix}/${file}`);
  if (JSON.stringify(members.sort()) !== JSON.stringify(expected.sort()))
    throw new Error("Unexpected registry archive contents.");
  for (const [file, contents] of Object.entries(files)) {
    const bytes = execFileSync("tar", ["-xOf", archive, `${prefix}/${file}`]);
    if (!bytes.equals(contents)) throw new Error(`Packaged file differs: ${file}`);
  }
}

function sourceRevision() {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  if (git("status", "--porcelain", "--untracked-files=all"))
    throw new Error("Registry staging requires a clean checkout.");
  const revision = git("rev-parse", "--verify", "HEAD");
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: staging runs directly outside Turborepo.
  const workflowRevision = process.env.GITHUB_SHA;
  if (workflowRevision && workflowRevision !== revision)
    throw new Error("The checkout does not match the workflow revision.");
  return revision;
}

function run(script, args = [], cwd = process.cwd()) {
  execFileSync(process.execPath, [resolve(script), ...args], { cwd, stdio: "inherit" });
}

function packNpm(work, stage, archive, files) {
  // Use only fixed command text. On Windows npm is a .cmd shim.
  execSync("npm pack --offline --ignore-scripts --silent", { cwd: stage });
  renameSync(join(stage, basename(archive)), archive);
  checkArchive(archive, "package", files);

  // Mirror the paths expected by sdk-api. Its isolated consumer loads both ESM
  // entrypoints from the new archive, using only the locked dependency locally.
  const baseline = "tests/compatibility/typescript";
  cpSync(baseline, join(work, baseline), { recursive: true });
  mkdirSync(join(work, "node_modules"));
  symlinkSync(
    realpathSync("packages/core/node_modules/zod"),
    join(work, "node_modules/zod"),
    "junction",
  );
  run("scripts/sdk-api.mjs", [], work);
}

function packCrate(stage, archive, files) {
  const target = resolve("target/registry");
  run("scripts/cargo.mjs", [
    "package",
    "--locked",
    "--offline",
    "--target-dir",
    target,
    "--manifest-path",
    join(stage, "Cargo.toml"),
  ]);
  const name = basename(archive, ".crate");
  const unpacked = join(target, "package", name);
  copyFileSync(`${unpacked}.crate`, archive);
  // Cargo normalizes Cargo.toml and preserves the exact input as Cargo.toml.orig.
  checkArchive(archive, name, {
    ...files,
    "Cargo.toml.orig": files["Cargo.toml"],
    "Cargo.toml": readFileSync(join(unpacked, "Cargo.toml")),
  });
  checkRustConsumer(unpacked, files["Cargo.lock"], target);
}

export function packRegistry(target, version, revision, work) {
  const npm = target === "npm";
  const source = npm ? "packages/core" : "crates/quantum-core";
  const manifest = npm ? "package.json" : "Cargo.toml";
  const metadata = registryManifest(
    target,
    version,
    revision,
    readFileSync(join(source, manifest), "utf8"),
  );
  run("packages/core/scripts/notices.mjs", ["--check"]);
  const files = {};
  for (const file of npm ? [...npmFiles, "LICENSE"] : rustInputs)
    files[file] = readFileSync(join(source, file));
  if (!files.LICENSE.equals(readFileSync("LICENSE"))) throw new Error("SDK license mismatch.");
  files["THIRD_PARTY_NOTICES.txt"] = readFileSync("packages/core/THIRD_PARTY_NOTICES.txt");
  files["README.md"] = Buffer.from(registryReadme(source, version, revision));
  files[manifest] = Buffer.from(metadata);
  if (!npm) files["Cargo.lock"] = Buffer.from(distributionLock(readFileSync("Cargo.lock", "utf8")));

  const output = join(work, "dist/sdk");
  const stage = npm ? join(work, source) : output;
  mkdirSync(output, { recursive: true });
  for (const [file, contents] of Object.entries(files)) {
    const path = join(stage, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents, { flag: "wx" });
  }
  const archive = join(output, `quantumlens-core-${version}.${npm ? "tgz" : "crate"}`);
  if (npm) packNpm(work, stage, archive, files);
  else packCrate(stage, archive, files);

  const sha256 = createHash("sha256").update(readFileSync(archive)).digest("hex");
  writeFileSync(join(output, "SHA256SUMS.txt"), `${sha256}  ${basename(archive)}\n`, {
    flag: "wx",
  });
  return output;
}

function stageRegistry([target, version, ...extra]) {
  if (extra.length)
    throw new Error("Usage: node scripts/registry.mjs <npm|crates> <0.2.0-alpha.N>");
  requireAlpha(target, version);
  const revision = sourceRevision();
  for (const path of ["dist", "dist/registry"]) {
    if (!existsSync(path)) mkdirSync(path);
    if (!lstatSync(path).isDirectory()) throw new Error("Expected a registry staging directory.");
  }
  const parent = realpathSync("dist/registry");
  const destination = join(parent, target);
  if (existsSync(destination))
    throw new Error(`Review existing dist/registry/${target} before staging.`);
  const work = mkdtempSync(join(parent, ".stage-"));
  try {
    const output = packRegistry(target, version, revision, work);
    if (sourceRevision() !== revision) throw new Error("Source revision changed while staging.");
    renameSync(output, destination);
    console.log(
      `Verified ${target} ${version} from ${revision} in dist/registry/${target}. Nothing published.`,
    );
  } finally {
    if (dirname(realpathSync(work)) === parent) rmSync(work, { recursive: true });
  }
}

if (import.meta.main) stageRegistry(process.argv.slice(2));
