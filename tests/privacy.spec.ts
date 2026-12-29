import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type Page, test } from "@playwright/test";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const amount = (page: Page) => page.getByLabel("Amount (optional)");

for (const [tool, label, value, initial] of [
  ["inspector", "Recipient address", "synthetic-recipient", ""],
  ["readiness", "Sync complete", "yes", "unknown"],
  ["developers", "Source 1", "transparent", "sapling"],
] as const) {
  test(`Back keeps previous ${tool} input out of the page before hydration`, {
    tag: "@beta",
  }, async ({ page }) => {
    await page.goto(`/${tool}/`);
    const field = page.getByLabel(label, { exact: true });
    await expect(field).toBeEnabled();
    if (tool === "inspector") await field.fill(value);
    else await field.selectOption(value);
    await expect(field).toHaveValue(value);
    await page.getByRole("link", { name: "QuantumLens home" }).click();
    await page.waitForURL((url) => url.pathname === "/");

    // WebKit can restore old controls into static HTML before React can clear them.
    const scripts = Promise.withResolvers<void>();
    await page.route("**/_next/static/**/*.js", async (route) => {
      await scripts.promise;
      await route.continue();
    });
    try {
      await page.goBack({ waitUntil: "domcontentloaded" });
      await expect(field).toBeDisabled();
      expect(await field.inputValue()).toBe(initial);
    } finally {
      scripts.resolve();
    }
    await expect(field).toBeEnabled();
    await expect(field).toHaveValue(initial);
  });
}

test("privacy is a public page with an offline test that does not save user data", async ({
  page,
  context,
  baseURL,
}) => {
  const calls: string[] = [];
  page.on("request", (r) => calls.push(r.url()));
  page.on("websocket", (s) => calls.push(s.url()));
  await page.goto("/privacy/");
  await page.waitForLoadState("networkidle");
  expect(calls.every((r) => r.startsWith(`${baseURL}/`))).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Script connections restricted")).toBeVisible();
  await expect(page.getByText("No simulation in this tab")).toBeVisible();
  await expect(button(page, "Clear session")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "What others can see." })).toBeVisible();
  await page.getByRole("link", { name: "Follow your data" }).click();
  await expect(page.locator("#data-title")).toBeInViewport();
  await button(page, "Pause animation").click();
  await expect(button(page, "Play animation")).toBeVisible();
  calls.length = 0;
  await context.setOffline(true);
  await button(page, "Run sample").click();
  await expect(page.getByText("Sample complete")).toBeVisible();
  await expect(page.locator(".check-answer dd")).toHaveText(["hidden", "public", "public"]);
  await button(page, "Run again").click();
  await expect(page.getByText("Sample complete")).toBeVisible();
  expect(calls.filter((r) => !r.startsWith("blob:"))).toEqual([]);
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  await context.setOffline(false);
  const event = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download offline simulator" }).click();
  expect((await event).suggestedFilename()).toBe("QuantumLens.html");
});

for (const mode of ["web", "file"]) {
  test(`privacy center keeps a draft in memory and clears it on request (${mode})`, async ({
    page,
    context,
  }) => {
    const file = mode === "file";
    const url = file
      ? pathToFileURL(resolve("apps/web/out/QuantumLens.html")).href
      : "/simulator/#shielded-example";
    const traffic: string[] = [];
    const issues: string[] = [];
    page.on("pageerror", (err) => issues.push(err.message));
    page.on("websocket", (ws) => traffic.push(ws.url()));
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (file) await context.setOffline(true);
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    const start = page.url();
    await context.setOffline(true);
    page.on("request", (r) => {
      if (!r.url().startsWith("blob:")) traffic.push(r.url());
    });
    await amount(page).fill("12.34");
    await button(page, "Simulate transaction").click();
    await expect(page.getByText("Simulation complete")).toBeVisible();
    await amount(page).fill("7.4321");
    await button(page, "Privacy center").click();
    await expect(page).toHaveURL(file ? /#privacy$/ : /\/privacy\/$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("You have an edited payment")).toBeVisible();
    await expect(page.locator("body")).not.toContainText("7.4321");
    await expect(page.locator("body")).not.toContainText("12.34");
    await expect(page.getByRole("link", { name: "Download offline simulator" })).toHaveCount(
      file ? 0 : 1,
    );
    if (file) await expect(page.getByText(/opened the standalone file/)).toBeVisible();
    await button(page, "Verify it yourself").click();
    await expect(page.locator("#verify-title")).toBeInViewport();
    await button(page, "Run sample").click();
    await expect(page.getByText("Sample complete")).toBeVisible();
    await button(page, "Manage your session").click();
    await expect(button(page, "Clear session")).toBeInViewport();
    await button(page, "Keep my session and go back").click();
    await expect(page).toHaveURL(start);
    await expect(amount(page)).toHaveValue("7.4321");
    await expect(button(page, "Privacy center")).toBeFocused();
    await page.getByText("Previous report").click();
    await expect(page.locator(".previous")).toContainText("12.34 ZEC");
    await page.goForward();
    await expect(button(page, "Clear session")).toBeInViewport();
    await page.goBack();
    await expect(amount(page)).toHaveValue("7.4321");
    await button(page, "Local only").click();
    await button(page, "Clear session").click();
    await expect(amount(page)).toHaveValue("1.50");
    await expect(page.getByText("Session cleared")).toBeVisible();
    await expect(page.getByText("Previous report")).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Send to" })).toHaveText(/Transparent/);
    expect(issues).toEqual([]);
    expect(traffic).toEqual([]);
  });
}

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`privacy sections are readable and scroll without overlays at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/privacy/");
    await expect(page.locator(".hero-art canvas")).toBeVisible();
    await expect(page.getByRole("link", { name: "Follow your data" })).toBeInViewport();
    await expect(page.locator("main section")).toHaveCount(8);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    if (width <= 1030) await button(page, "Open menu").click();
    await page.getByRole("navigation").getByRole("link", { name: "Your session" }).click();
    await expect(page.locator("#session-title")).toBeInViewport();
    await page.getByRole("link", { name: "Back to top" }).click();
    await expect(page.locator("#pc-title")).toBeInViewport();
    await page.locator("header").getByRole("link", { name: "Open simulator" }).click();
    await expect(amount(page)).toHaveValue("1.50");
  });
}
test("a missing policy or unavailable browser feature is never presented as a successful check", async ({
  page,
}) => {
  await page.route("**/privacy/", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /<meta http-equiv="Content-Security-Policy"[^>]*>/i,
      "",
    );
    await route.fulfill({ response, body });
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, "Worker", { value: undefined });
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = new Proxy(original, {
      apply(target, self, args) {
        return args[0] === "webgl2" ? null : Reflect.apply(target, self, args);
      },
    });
  });
  await page.goto("/privacy/");
  await expect(page.locator(".shield-still")).toBeVisible();
  await expect(page.getByText("No connection rule detected")).toBeVisible();
  await button(page, "Run sample").click();
  await expect(page.getByText(/local check couldn’t run/)).toBeVisible();
  await expect(page.getByText("Sample complete")).toHaveCount(0);
});
