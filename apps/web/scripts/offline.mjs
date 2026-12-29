import { createHash } from "node:crypto";
import { glob, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { build } from "esbuild";

// Use the same components, embedded worker, and compiled Tailwind stylesheet.
// No Next.js router or server is needed to open the result via file://.
const { outputFiles } = await build({
  stdin: {
    contents:
      'import {createRoot} from "react-dom/client"; import Simulator from "./components/simulator"; createRoot(document.getElementById("root")).render(<Simulator standalone/>);',
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  jsx: "automatic",
  tsconfig: "tsconfig.json",
  bundle: true,
  minify: true,
  write: false,
  target: "es2022",
  format: "iife",
  legalComments: "inline",
  define: { "process.env.NODE_ENV": '"production"' },
});
const js = outputFiles[0].text;
const hash = createHash("sha256").update(js).digest("base64");
let css = "";
const page = await readFile("out/simulator/index.html", "utf8");
for await (const path of glob("out/_next/static/**/*.css")) {
  const href = path.replaceAll("\\", "/").replace(/^out\//, "/");
  if (!page.includes(`href="${href}"`)) continue;
  let sheet = await readFile(path, "utf8");
  for (const [url, asset] of sheet.matchAll(/url\(["']?([^"')]+\.woff2)["']?\)/g)) {
    const bytes = await readFile(resolve(dirname(path), asset));
    sheet = sheet.replaceAll(url, `url(data:font/woff2;base64,${bytes.toString("base64")})`);
  }
  css += sheet;
}
if (!css || /url\((?!data:)/.test(css) || /<\/script/i.test(js))
  throw new Error("Unresolved offline assets");
const policy = `default-src 'none'; script-src 'wasm-unsafe-eval' 'sha256-${hash}'; style-src 'unsafe-inline'; font-src data:; img-src data:; worker-src blob:; connect-src 'none'; form-action 'none'; base-uri 'none'`;
const licenses = await Promise.all(
  ["geist", "geist-mono"].map((name) =>
    readFile(`node_modules/@fontsource-variable/${name}/LICENSE`, "utf8"),
  ),
);
licenses.push(await readFile("app/fonts/OFL.txt", "utf8"));
const qrLicense = await readFile("node_modules/jsqr/LICENSE", "utf8");
licenses.push(qrLicense);
licenses.push(await readFile("../../LICENSE", "utf8"));
licenses.push(await readFile("../../packages/core/THIRD_PARTY_NOTICES.txt", "utf8"));
if (licenses.some((license) => /--!?>/.test(license))) throw new Error("Unsafe license comment");
await writeFile("out/jsqr-license.txt", qrLicense);
const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>QuantumLens | Offline Zcash simulator</title>
<style>${css}</style></head>
<body><div id="root"></div><noscript>Enable JavaScript for the local simulator.</noscript>
<script>${js}</script><!-- ${licenses.join("\n")} --></body></html>`;
await writeFile("out/QuantumLens.html", html);
await writeFile(
  "out/SHA256SUMS.txt",
  `${createHash("sha256").update(html).digest("hex")}  QuantumLens.html\n`,
);
