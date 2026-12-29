import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("keeps local build paths out of the WebAssembly embedded in the SDK", () => {
  const wasm = readFileSync(new URL("../generated/quantum_core_bg.wasm", import.meta.url));
  const sdk = readFileSync(new URL("../dist/index.js", import.meta.url), "utf8");
  expect(sdk.includes(wasm.toString("base64"))).toBe(true);
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  for (const dir of [root, homedir(), process.env.CARGO_HOME]) {
    if (!dir || dir.length < 3) continue;
    expect(wasm.includes(dir) || wasm.includes(dir.replaceAll("\\", "/"))).toBe(false);
  }
});
