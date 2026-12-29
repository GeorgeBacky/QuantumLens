// Run against an independent npm installation of the packed SDK.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium, firefox, webkit } from "@playwright/test";
import { build } from "esbuild";

if (process.argv.length !== 3) throw new Error("Provide the installed consumer directory.");
const consumer = resolve(process.argv[2]);
const entry = "node_modules/@quantumlens/core/dist/index.js";
assert(
  readFileSync(join(consumer, entry)).equals(
    readFileSync(new URL("../dist/index.js", import.meta.url)),
  ),
  "Install the freshly packed SDK in the test consumer.",
);

const corpus = JSON.parse(
  readFileSync(new URL("../../../tests/compatibility/privacy.json", import.meta.url), "utf8"),
);
const bundle = await build({
  absWorkingDir: consumer,
  stdin: {
    resolveDir: consumer,
    contents: `
      import { reviewPayment, recommendPayment } from "@quantumlens/core";
      self.onmessage = ({ data: { reviews, rankings } }) => {
        const cases = Object.values(reviews).map(({ plan }) => reviewPayment(plan));
        const results = Object.values(rankings).map(({ plans }) =>
          recommendPayment(plans.map(id => reviews[id].plan))
        );
        self.postMessage({ cases, results });
      };
    `,
  },
  bundle: true,
  platform: "browser",
  target: "es2022",
  write: false,
  metafile: true,
});
assert(Object.hasOwn(bundle.metafile.inputs, entry), "Expected the installed SDK entry point.");

const origin = "https://sdk.invalid/";
const policy =
  "default-src 'none'; script-src 'wasm-unsafe-eval' blob:; worker-src blob:; connect-src 'none'";

async function check(engine) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    let unexpected = 0;
    await context.route("**/*", (route) => {
      const url = route.request().url();
      if (url === origin && route.request().isNavigationRequest()) {
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Offline SDK consumer</title>",
          headers: { "Content-Security-Policy": policy },
        });
      }
      // WebKit also routes the in-memory worker script through this handler.
      if (url.startsWith(`blob:${origin}`)) return route.continue();
      unexpected++;
      return route.abort();
    });
    await page.goto(origin);
    await context.setOffline(true);
    const report = await page.evaluate(
      async ({ source, data }) => {
        const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
        const worker = new Worker(url);
        let timer;
        try {
          return await new Promise((resolve, reject) => {
            timer = setTimeout(() => reject(new Error("Worker timed out")), 15000);
            worker.onmessage = (event) => resolve(event.data);
            worker.onerror = (event) => reject(new Error(event.message || "Worker failed"));
            worker.postMessage(data);
          });
        } finally {
          clearTimeout(timer);
          worker.terminate();
          URL.revokeObjectURL(url);
        }
      },
      { source: bundle.outputFiles[0].text, data: corpus },
    );
    assert.equal(unexpected, 0, "Unexpected request in the offline test");
    assert.deepEqual(
      report.cases.map(({ assessment, notices }) => ({
        assessment,
        notices: notices.map(({ message, ...notice }) => notice),
      })),
      Object.values(corpus.reviews).map(({ assessment, notices }) => ({ assessment, notices })),
    );
    assert.deepEqual(
      report.results.map(({ message, ...result }) => result),
      Object.values(corpus.rankings).map(({ plans, expected }) => ({
        ...expected,
        assessments: plans.map((id) => corpus.reviews[id].assessment),
      })),
    );
    console.log(`${engine.name()} passed offline worker reviews and rankings.`);
  } finally {
    await browser.close();
  }
}

for (const engine of [chromium, firefox, webkit]) await check(engine);
