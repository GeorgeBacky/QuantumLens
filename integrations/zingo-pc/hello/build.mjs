import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const here = import.meta.dirname;
const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const workspace = createRequire(new URL("../../../apps/web/package.json", import.meta.url));

export async function render(desktop, output) {
  const { build } = workspace("esbuild");
  const { outputFiles } = await build({
    absWorkingDir: desktop,
    stdin: {
      contents: readFileSync(join(here, "ui.tsx"), "utf8"),
      loader: "tsx",
      resolveDir: desktop,
    },
    bundle: true,
    write: false,
    minify: true,
    outdir: "render",
    define: { "process.env.NODE_ENV": '"production"', "process.env.PUBLIC_URL": '""' },
    loader: Object.fromEntries(
      [".woff2", ".ttf", ".woff", ".png", ".svg", ".webp", ".jpg", ".gif"].map((ext) => [
        ext,
        "dataurl",
      ]),
    ),
  });
  const text = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text;
  writeFileSync(join(output, "ui.js"), text(".js"));
  writeFileSync(
    join(output, "ui.css"),
    `${text(".css")}\n${readFileSync(join(here, "ui.css"), "utf8")}`,
  );
  writeFileSync(
    join(output, "index.html"),
    `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<title>Zingo PC · QuantumLens · NU8 regtest only</title>
<link rel="stylesheet" href="ui.css"></head>
<body><div id="root"></div><script src="ui.js"></script></body></html>`,
  );
}

if (import.meta.main) {
  const [checkout, addon, digest, zip, target, ...extra] = process.argv.slice(2);
  if (!target || extra.length || process.platform !== "win32" || process.arch !== "x64")
    throw new Error(
      "Supply the prepared desktop, NU8 add-on, trusted digest, Electron ZIP and a new directory.",
    );
  const desktop = realpathSync(checkout),
    out = resolve(target);
  const req = createRequire(join(desktop, "package.json"));
  const version = req("electron/package.json").version;
  if (
    version !== "45.6.1" ||
    hash(zip) !== req("electron/checksums.json")[`electron-v${version}-win32-x64.zip`]
  )
    throw new Error("Unverified Electron runtime");
  if (!/^[a-f0-9]{64}$/i.test(digest) || digest.toLowerCase() !== hash(addon))
    throw new Error("Unverified native add-on");
  mkdirSync(out);
  execFileSync("tar.exe", ["-xf", zip, "-C", out], { windowsHide: true });
  const app = join(out, "resources/app");
  mkdirSync(app);
  const lab = join(app, "hello");
  mkdirSync(lab);
  mkdirSync(join(app, "regtest"));
  writeFileSync(
    join(app, "package.json"),
    JSON.stringify({
      name: "zingo-pc-hello-regtest",
      productName: "Zingo PC Regtest",
      version: "0.0.1",
      main: "hello/entry.cjs",
    }),
  );
  for (const name of ["entry.cjs", "preload.cjs", "session.cjs", "spend.cjs"])
    copyFileSync(join(here, name), join(lab, name));
  for (const name of ["regtest.py", "sign.mjs", "results.json", "comparisons.json"])
    copyFileSync(join(here, "../regtest", name), join(app, "regtest", name));
  copyFileSync(join(desktop, "public/electron.js"), join(lab, "zingo.cjs"));
  copyFileSync(addon, join(lab, "native.node"));
  if (hash(join(lab, "native.node")) !== digest.toLowerCase())
    throw new Error("Native copy mismatch");
  await render(desktop, lab);
  console.log("Prepared the dedicated Electron regtest app. No wallet has been opened.");
}
