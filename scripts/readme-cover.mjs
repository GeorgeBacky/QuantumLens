// Render the documentation header with the same local assets as the landing page.
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const web = new URL("../apps/web/", import.meta.url);
const target = new URL("../docs/", import.meta.url);
const asset = async (path, type) =>
  `data:${type};base64,${(await readFile(new URL(path, web))).toString("base64")}`;
const font = await asset(
  "node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
  "font/woff2",
);
const logo = await asset("app/icon.svg", "image/svg+xml");
const scene = await asset("public/zcash.webp", "image/webp");
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 900, height: 258 },
    deviceScaleFactor: 2,
    offline: true,
  });
  await page.setContent(`<!doctype html>
    <meta charset="utf-8">
    <style>
      @font-face { font-family: Geist; src: url("${font}"); font-weight: 100 900 }
      body { margin: 0; background: #080809; color: #fafafa; font-family: Geist; }
      main { height: 100vh; display: grid; align-content: center; padding-left: 46px;
        background: url("${scene}") right -24px center / 492px auto no-repeat; }
      h1 { margin: 0; display: flex; gap: 12px; align-items: center;
        font-size: 55px; line-height: 1.1; font-weight: 680; letter-spacing: -.066em; }
      img { width: 57px; height: 57px; }
      p { font-size: 22px; font-weight: 440; margin: 14px 0 0 3px; color: #dddde2;
        letter-spacing: -.035em; }
      strong { font-weight: 520; color: #ffca57; }
    </style>
    <main>
      <h1><img alt="" src="${logo}">QuantumLens</h1>
      <p>Pre-signing privacy reviews for <strong>Zcash</strong></p>
    </main>`);
  await page.evaluate(() => document.fonts.ready);
  await mkdir(target, { recursive: true });
  await page.screenshot({ path: fileURLToPath(new URL("quantumlens.png", target)) });
} finally {
  await browser.close();
}
