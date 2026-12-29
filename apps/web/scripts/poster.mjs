import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { build } from "esbuild";

// Refresh the no-WebGL still from the same Three.js camera and geometry as the hero.
// From apps/web run node scripts/poster.mjs after changing the scene.
const { outputFiles } = await build({
  entryPoints: ["lib/hero-scene.ts"],
  bundle: true,
  write: false,
  format: "iife",
  globalName: "hero",
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1488, height: 1002 } });
  page.on("console", (msg) => {
    if (msg.type() === "error") throw new Error(msg.text());
  });
  await page.setContent('<canvas width="1488" height="1002"></canvas>');
  await page.addScriptTag({ content: outputFiles[0].text });
  const base64 = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const canvas = document.querySelector("canvas");
        const controller = window.hero.mountHero(canvas, (ready) => {
          if (ready) resolve(canvas.toDataURL("image/webp", 0.95).split(",")[1]);
        });
        if (!controller) reject(new Error("WebGL2 required for export"));
        else controller.pause(true);
      }),
  );
  await writeFile("public/zcash.webp", Buffer.from(base64, "base64"));
} finally {
  await browser.close();
}
