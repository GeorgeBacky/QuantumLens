import { createHash } from "node:crypto";
import { constants, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prepare } from "../prepare.mjs";

// Only a disposable clone can receive the lab initializer. The ordinary wallet
// and its Windows build never compile these fixture exports.
export function isolate(text) {
  const source = text.replaceAll("\r\n", "\n");
  if (
    createHash("sha256").update(source).digest("hex") !==
    "1f729bca58771a36a031afebe5ea55a1be977bf8247d3d25c877551b6ea3ec75"
  )
    throw new Error("Review native entry points against the pinned checkout.");
  const start = source.indexOf("#[neon::main]");
  const end = source.indexOf("\n}", start) + 2;
  const init = `mod hello_fixture;
#[neon::main]
fn main(mut cx: ModuleContext) -> NeonResult<()> {
    hello_fixture::register(&mut cx)?;
    cx.export_function("send", send)?;
    cx.export_function("confirm", confirm)?;
    cx.export_function("stop_sync", stop_sync)?;
    cx.export_function("poll_sync", poll_sync)?;
    cx.export_function("parse_address", parse_address)?;
    cx.export_function("deinitialize", deinitialize)?;
    #[cfg(target_os = "windows")]
    cx.export_function("checkWindowsHello", check_windows_hello)?;
    #[cfg(target_os = "windows")]
    cx.export_function("verifyWindowsUser", verify_windows_user)?;
    Ok(())
}`;
  return source.slice(0, start) + init + source.slice(end);
}

if (import.meta.main) {
  const [desktop, local, ...rest] = process.argv.slice(2);
  if (!desktop || rest.length)
    throw new Error("Supply a new desktop directory and optional local upstream.");
  prepare(desktop, local);
  const src = join(desktop, "native/src");
  const lib = join(src, "lib.rs");
  const isolated = isolate(readFileSync(lib, "utf8"));
  copyFileSync(
    join(import.meta.dirname, "fixture.rs"),
    join(src, "hello_fixture.rs"),
    constants.COPYFILE_EXCL,
  );
  writeFileSync(lib, isolated);
  const profile = readFileSync(join(import.meta.dirname, "../regtest/proving.toml"), "utf8");
  writeFileSync(
    join(desktop, "hello.toml"),
    profile.replaceAll("[profile.test.", "[profile.dev."),
    { flag: "wx" },
  );
}
