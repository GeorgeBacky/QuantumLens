import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { isolate } from "./prepare.mjs";

test("refuse a different upstream native initializer", () => {
  const sample = `#[neon::main]
fn main(mut cx: ModuleContext) -> NeonResult<()> {
    cx.export_function("init_from_seed", init_from_seed)?;
    cx.export_function("get_seed", get_seed)?;
    Ok(())
}
`;
  assert.throws(() => isolate(sample));
});

// biome-ignore lint/suspicious/noUndeclaredEnvVars: Standalone test against an isolated desktop checkout.
const desktop = process.env.QL_DESKTOP;
test("the test add-on has no external wallet, key, swap or endpoint setup exports", {
  skip: !desktop,
}, () => {
  const source = readFileSync(join(desktop, "native/src/lib.rs"), "utf8");
  const entry = isolate(source);
  assert.doesNotMatch(entry, /cx\.export_function\("(?:init_|get_|set_|delete_|save_|shield)/);
  assert.match(entry, /hello_fixture::register/);
  assert.match(entry, /cx\.export_function\("confirm", confirm\)/);
  assert.match(entry, /cx\.export_function\("verifyWindowsUser", verify_windows_user\)/);
  assert.throws(() => isolate(entry));
});
