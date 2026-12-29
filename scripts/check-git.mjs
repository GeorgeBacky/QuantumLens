import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
function paths(args, input) {
  const output = execFileSync("git", args, { cwd: root, encoding: "utf8", input });
  return output.split("\0").filter(Boolean);
}

// Probe Git itself so that negated patterns and nested paths are covered.
const local = [
  ".env",
  "apps/web/.env.production.local",
  ".npmrc",
  ".cargo/credentials",
  "crates/quantum-core/.cargo/credentials.toml",
  ".codex/config.toml",
  ".agents/skills/local/SKILL.md",
  "wallet.dat",
  "backup/wallet.db",
  "regtest/zingo-wallet.dat",
  "regtest/zingo-regtest.exe",
  "regtest/NU8/zebra.toml",
  "build/native.node",
  "downloads/Zingo-PC.zip",
  "private/seed.txt",
  "downloads/report.qlens.json",
  "packages/core/examples/personal.qlens.json",
  "secrets/signing.pem",
  "secrets/key.p12",
  "packages/core/generated/quantum_core_bg.wasm",
  "apps/web/generated/worker.ts",
  "apps/web/.next/cache/file",
  "apps/web/out/QuantumLens.html",
  "apps/web/public/network/summary.json",
  "apps/web/public/network/summary.json.123.tmp",
  "playwright/.auth/user.json",
  "test-results/trace.zip",
  "test-results-firefox/error-context.md",
  "reports/review.log",
  "quantumlens-core-0.2.0.tgz",
  "packages/quantum-core-0.2.0-alpha.3.crate",
  "target/release/example",
  "dist/release/quantumlens-release.json",
  "dist/release/quantumlens-release.json.sig",
  "dist/release/QuantumLens.html",
  "dist/beta-example/site/index.html",
  "dist/beta-example/site.sha256",
];
const source = [
  "LICENSE",
  "packages/core/LICENSE",
  "integrations/zingo-pc/regtest/sign.mjs",
  "Cargo.lock",
  "crates/quantum-core/examples/recommend.rs",
  "pnpm-lock.yaml",
  ".github/workflows/verify.yml",
  "packages/core/examples/example.qlens.json",
  "apps/web/public/zcash.webp",
  "apps/web/public/_headers",
  "packages/core/examples/preview.mjs",
  "packages/core/examples/review.mjs",
  "packages/core/examples/recommend.mjs",
  "packages/core/examples/wallet-preview.mjs",
  "tests/consumer.mts",
  "apps/web/app/fonts/instrument-sans.woff2",
];
const ignored = new Set(
  paths(["check-ignore", "--no-index", "--stdin", "-z"], [...local, ...source, ""].join("\0")),
);
const failures = [
  ...local.filter((path) => !ignored.has(path)),
  ...source.filter((path) => ignored.has(path)),
];
if (failures.length) throw new Error(`Unexpected ignore rules for ${failures.join(", ")}`);

// Use the project's rules alone. A contributor's global exclusions are personal.
const tracked = paths(["ls-files", "-z", "--cached", "--ignored", "--exclude-from=.gitignore"]);
if (tracked.length) {
  throw new Error(
    `${tracked.length} ignored file(s) in the index. Review git ls-files -ci --exclude-from=.gitignore locally.`,
  );
}
console.log("Git ignore rules and tracked paths passed.");
