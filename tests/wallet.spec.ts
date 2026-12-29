import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type Page, test } from "@playwright/test";

const sample = {
  schemaVersion: 1,
  network: "mainnet",
  syncComplete: true,
  pools: { transparent: true, ironwood: true, sapling: true, orchard: null, sprout: false },
};
const radio = (page: Page, name: string, answer: string) =>
  page.getByRole("group", { name, exact: true }).getByRole("radio", { name: answer, exact: true });
const file = (data: unknown, name = "report.qlens.json") => ({
  name,
  mimeType: "application/json",
  buffer: Buffer.from(typeof data === "string" ? data : JSON.stringify(data)),
});
for (const offline of [false, true])
  test(`private wallet review, edit and erase (${offline ? "file" : "hosted"})`, async ({
    page,
    context,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (offline) await context.setOffline(true);
    await page.goto(
      offline
        ? `${pathToFileURL(resolve("apps/web/out/QuantumLens.html")).href}#wallet`
        : "/wallet/",
    );
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Wallet analysis");
    await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
      "content",
      /connect-src 'none'/,
    );
    await page.waitForLoadState("networkidle");
    const calls: string[] = [];
    page.on("request", (r) => {
      if (!r.url().startsWith("blob:")) calls.push(r.url());
    });
    page.on("websocket", (r) => calls.push(r.url()));
    await context.setOffline(true);
    const original = page.url();
    const report = page.locator("#wallet-report");
    await page.getByRole("button", { name: "Try an example" }).click();
    await expect(report).toContainText("Example report");
    await expect(
      report.getByRole("row", { name: /Sapling Hidden Hidden Inferable Public/ }),
    ).toBeVisible();
    await expect(
      report.getByRole("row", { name: /Ironwood Hidden Hidden Hidden Public/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Clear review" }).click();
    await expect(report).toHaveCount(0);
    await radio(page, "Sync complete", "Yes").check();
    await radio(page, "Transparent", "Yes").check();
    await page.getByRole("button", { name: "Review answers" }).click();
    await expect(report).toContainText("Partial review");
    await expect(report).toContainText("Transparent funds");
    await expect(
      report.getByRole("row", { name: /Transparent Public Hidden Inferable Public/ }),
    ).toBeVisible();
    await radio(page, "Sync complete", "No").check();
    await expect(report).toHaveCount(0);
    await page.getByRole("button", { name: "Review answers" }).click();
    await expect(report).toContainText("Finish syncing");
    await expect(report.getByRole("table")).toHaveCount(0);
    const upload = page.getByLabel("Open summary file");
    await upload.setInputFiles(file(sample));
    await expect(report).toContainText("Imported summary");
    await expect(report).toContainText("Orchard");
    await expect(upload).toHaveValue("");
    await expect(page).toHaveURL(original);
    if (!offline)
      expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([
        0, 0,
      ]);
    const nav = page.getByRole("navigation", { name: "Main" });
    const launch = page.locator("header").getByRole("button", { name: "Open simulator" });
    const readiness = offline ? /#readiness$/ : /\/readiness\/$/;
    await nav.getByRole("button", { name: "Tools", exact: true }).click();
    await nav.getByRole("button", { name: "Wallet readiness", exact: true }).click();
    await expect(page).toHaveURL(readiness);
    await expect(launch).toBeVisible();
    const sync = page.getByRole("combobox", { name: "Sync complete" });
    await sync.selectOption("yes");
    await page.goBack();
    await expect(page).toHaveURL(original);
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await expect(launch).toBeVisible();
    await expect(report).toHaveCount(0);
    await expect(radio(page, "Transparent", "Unsure")).toBeChecked();
    await page.goForward();
    await expect(page).toHaveURL(readiness);
    await expect(sync).toHaveValue("unknown");
    await expect(launch).toBeVisible();
    expect(calls).toEqual([]);
  });
test("unsafe files fail closed and neither filename nor contents are displayed", async ({
  page,
}) => {
  const log: string[] = [];
  page.on("console", (e) => log.push(e.text()));
  await page.goto("/wallet/");
  await page.waitForLoadState("networkidle");
  const input = page.getByLabel("Open summary file");
  const report = page.locator("#wallet-report");
  for (const bad of [
    file(sample, "sensitive-backup.json"),
    file({ ...sample, key: "sensitive-sample" }, "sensitive.qlens.json"),
    file({ ...sample, pools: { ...sample.pools, balance: 405 } }),
    file({ ...sample, network: "testnet" }),
    file(`{"schemaVersion":2,${JSON.stringify(sample).slice(1)}`),
    file(JSON.stringify(sample) + " ".repeat(4096)),
    file("sensitive-sample"),
  ]) {
    await input.setInputFiles(file(sample));
    await expect(report).toContainText("Imported summary");
    await input.setInputFiles(bad);
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Couldn’t read");
    await expect(input).toHaveValue("");
    await expect(report).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("sensitive");
    await expect(radio(page, "Transparent", "Unsure")).toBeChecked();
  }
  expect(log.join("")).not.toContain("sensitive");
});
test("the sample download always contains the same fictional inputs and can be reopened offline", async ({
  page,
  context,
}) => {
  await page.goto("/wallet/");
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  const demo = page.getByRole("link", { name: "Sample file" });
  const original = await demo.getAttribute("href");
  await radio(page, "Sprout", "Yes").check();
  await radio(page, "Transparent", "No").check();
  await expect(demo).toHaveAttribute("href", original ?? "");
  const downloaded = page.waitForEvent("download");
  await demo.click();
  const saved = await downloaded;
  expect(saved.suggestedFilename()).toBe("example.qlens.json");
  const stream = await saved.createReadStream();
  const bytes: Buffer[] = [];
  for await (const part of stream) bytes.push(part);
  const content = Buffer.concat(bytes).toString();
  expect(JSON.parse(content)).toEqual({ ...sample, pools: { ...sample.pools, orchard: false } });
  await page.getByLabel("Open summary file").setInputFiles(file(content));
  await expect(page.locator("#wallet-report")).toContainText("Imported summary");
  await expect(radio(page, "Sprout", "No")).toBeChecked();
});
test("page exit clears answers and an active review", async ({ page }) => {
  await page.goto("/wallet/");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Try an example" }).click();
  await expect(page.locator("#wallet-report")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(page.locator("#wallet-report")).toHaveCount(0);
  await expect(radio(page, "Ironwood", "Unsure")).toBeChecked();
});
test("returning from wallet tools preserves the simulator draft and drops the wallet review", async ({
  page,
}) => {
  await page.goto("/simulator/");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Amount (optional)").fill("0.04258612");
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("button", { name: "Tools", exact: true }).click();
  await nav.getByRole("button", { name: "Wallet analysis", exact: true }).click();
  await expect(page).toHaveURL(/\/wallet\/$/);
  await page.getByRole("button", { name: "Try an example" }).click();
  await expect(page.locator("#wallet-report")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("0.04258612");
  await page.getByRole("button", { name: "Back to simulator" }).click();
  await expect(page.getByLabel("Amount (optional)")).toHaveValue("0.04258612");
  await page.goForward();
  await expect(page.locator("#wallet-report")).toHaveCount(0);
  await expect(radio(page, "Transparent", "Unsure")).toBeChecked();
});
test("the homepage links to a standalone wallet page with keyboard controls", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  const tools = nav.getByRole("button", { name: "Tools", exact: true });
  await expect(tools).toBeEnabled();
  await tools.press("Enter");
  await nav.getByRole("link", { name: "Wallet analysis", exact: true }).press("Enter");
  await expect(page).toHaveURL(/\/wallet\/$/);
  const start = page.getByRole("button", { name: "Start review" });
  await expect(start).toBeEnabled();
  await start.press("Enter");
  await expect(page.locator("#wallet-answers")).toBeFocused();
  const unsure = radio(page, "Sync complete", "Unsure");
  await expect(unsure).toBeEnabled();
  await unsure.press("ArrowLeft");
  await expect(radio(page, "Sync complete", "No")).toBeChecked();
  await page.getByRole("button", { name: "Review answers" }).press("Enter");
  await expect(page.locator("#wallet-report")).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
for (const width of [320, 390, 768, 1024, 1440])
  test(`wallet analysis and report fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/wallet/");
    await page.getByRole("button", { name: "Try an example" }).click();
    await expect(page.locator("#wallet-report")).toContainText("Example report");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(
      await page.locator("#wallet-report table").evaluate((t) => t.getBoundingClientRect().right),
    ).toBeLessThanOrEqual(width);
  });
