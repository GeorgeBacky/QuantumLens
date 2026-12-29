import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type Page, test } from "@playwright/test";

const choose = async (page: Page, group: string, type: string) => {
  const selector = page.getByRole("group", { name: group, exact: true });
  await selector.locator("label").filter({ hasText: type }).click();
  await expect(selector.getByRole("radio", { name: type })).toBeChecked();
};

test("the guide links from home and explains all four examples in sync with the simulator", async ({
  page,
  context,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("link", { name: "How it works" }).click();
  await expect(page).toHaveURL(/\/guide\/$/);
  // The Three.js module loads after hydration. The network can be idle before
  // its first request, particularly when several browsers are starting up.
  await expect(page.locator(".flow")).toHaveAttribute("data-renderer", "three");
  await context.setOffline(true);
  await expect(page.locator(".flow")).toHaveAttribute("data-renderer", "three");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const fields = page.locator(".guide-rows .visibility");
  const check = page.locator("#guide-check");
  await expect(fields).toHaveText(["Public", "Hidden", "Inferable", "Public"]);
  await page.getByRole("button", { name: "Test yourself" }).click();
  await expect(check).toBeFocused();
  await check.getByRole("button", { name: /^Hidden/ }).click();
  await expect(check.getByRole("status")).toContainText("Try again");
  await check.getByRole("button", { name: /^Inferable/ }).click();
  await expect(check.getByRole("status")).toContainText("That’s right");
  await choose(page, "Send from", "Shielded");
  await page.locator(".flow").scrollIntoViewIfNeeded();
  await expect(page.locator(".flow")).toHaveAttribute("data-renderer", "three");
  await expect(check.getByRole("status")).toBeEmpty();
  await expect(fields).toHaveText(["Hidden", "Hidden", "Hidden", "Public"]);
  await choose(page, "Send to", "Transparent");
  await expect(fields).toHaveText(["Hidden", "Public", "Public", "Public"]);
  await choose(page, "Send from", "Transparent");
  await expect(fields).toHaveText(["Public", "Public", "Public", "Public"]);
  await expect(page.getByRole("img", { name: /from Transparent to Transparent/ })).toBeVisible();
  await page.getByRole("button", { name: "Open this example" }).click();
  await expect(page).toHaveURL(/\/simulator\/$/);
  await expect(page.getByText("Fully public", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Amount (optional)")).toHaveValue("1.50");
});

for (const file of [false, true]) {
  test(`guide only uses examples and preserves local drafts (${file ? "file" : "web"})`, async ({
    page,
    context,
  }) => {
    const url = file
      ? pathToFileURL(resolve("apps/web/out/QuantumLens.html")).href
      : "/simulator/#shielded-example";
    if (file) await context.setOffline(true);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    const start = page.url();
    const traffic: string[] = [];
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (r) => {
      if (!r.url().startsWith("blob:")) traffic.push(r.url());
    });
    page.on("websocket", (s) => traffic.push(s.url()));
    await context.setOffline(true);
    const amount = page.getByLabel("Amount (optional)");
    await amount.fill("7.5123");
    await page.getByRole("button", { name: "Simulate transaction" }).click();
    await expect(page.getByText("Simulation complete")).toBeVisible();
    await amount.fill("9.314");
    const open = page.getByRole("button", { name: "How to read your report" });
    await open.click();
    await expect(page).toHaveURL(file ? /#guide$/ : /\/guide\/$/);
    await expect(page.locator("#guide-title")).toBeFocused();
    await expect(page.locator("body")).not.toContainText(/7\.5123|9\.314/);
    await expect(page.getByText("Open this example")).toHaveCount(0);
    await choose(page, "Send from", "Shielded");
    await page.locator("main").getByRole("button", { name: "Read the report" }).click();
    await expect(page.locator("#guide-verdict")).toBeInViewport();
    await page.goBack();
    await expect(page).toHaveURL(start);
    await expect(open).toBeFocused();
    await expect(amount).toHaveValue("9.314");
    await page.goForward();
    await expect(page.locator("#guide-verdict")).toBeInViewport();
    await expect(page.locator("#guide-verdict")).toHaveText("Shielded payment.");
    await page.locator("main").getByRole("button", { name: "Back to simulator" }).click();
    await expect(amount).toHaveValue("9.314");
    await page.getByText("Previous report").click();
    await expect(page.locator(".previous")).toContainText("7.5123 ZEC");
    expect(errors).toEqual([]);
    expect(traffic).toEqual([]);
  });
}

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`guide controls and explanations fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/guide/");
    await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
    const source = page.getByRole("group", { name: "Send from" });
    await source.getByRole("radio", { name: "Transparent" }).press("ArrowRight");
    await expect(source.getByRole("radio", { name: "Shielded" })).toBeChecked();
    await expect(page.locator(".guide-live")).toContainText("Hidden");
    await page.locator("main").getByRole("button", { name: "Read the report" }).click();
    await expect(page.locator("#guide-report")).toBeFocused();
    await expect(page.locator("#guide-verdict")).toBeInViewport();
    await page.getByRole("button", { name: "Change the example" }).click();
    await expect(source).toBeInViewport();
    await page.getByRole("button", { name: "Back to top" }).click();
    await expect(page.locator("#guide-title")).toBeInViewport();
    expect(
      await page
        .locator("main")
        .evaluate((el) =>
          [
            document.documentElement,
            ...el.querySelectorAll(
              "button, label, .guide-rows dt, fieldset, .guide-live, .node-label",
            ),
          ]
            .filter(
              (e) =>
                e.scrollWidth > e.clientWidth + 1 ||
                e.getBoundingClientRect().right > innerWidth + 1 ||
                e.getBoundingClientRect().left < -1,
            )
            .map((e) => e.textContent),
        ),
    ).toEqual([]);
  });
}
