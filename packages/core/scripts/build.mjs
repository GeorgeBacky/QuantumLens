import { build } from "esbuild";
import { run } from "../../../scripts/toolchain.mjs";

run(
  "cargo",
  "build",
  "--locked",
  "--release",
  "--target",
  "wasm32-unknown-unknown",
  "--package",
  "quantum-core",
);
run(
  "wasm-bindgen",
  "--target",
  "web",
  "--omit-default-module-path",
  "--out-dir",
  "packages/core/generated",
  "target/wasm32-unknown-unknown/release/quantum_core.wasm",
);

// The main entry bundles WASM. The upgrade reference has no WASM or dependencies.
await build({
  entryPoints: ["src/index.ts", "src/upgrades.ts"],
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  external: ["zod/mini"],
  outdir: "dist",
  loader: { ".wasm": "binary" },
});
