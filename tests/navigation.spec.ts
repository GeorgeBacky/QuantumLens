import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type Page, test } from "@playwright/test";

const mainNav = (page: Page) => page.getByRole("navigation", { name: "Main", exact: true });
const menuButton = (page: Page, name: string) =>
  mainNav(page).getByRole("button", { name, exact: true });

test.use({ reducedMotion: "reduce" });

test("the public menu exposes all destinations and returns keyboard focus across breakpoints", async ({
  page,
}) => {
  await page.goto("/");
  const nav = mainNav(page);
  const link = (name: string) => nav.getByRole("link", { name, exact: true });
  const launch = page.locator("header").getByRole("link", { name: "Open simulator" });
  await expect(launch).toHaveAttribute("href", "/simulator/");
  for (const width of [1440, 1031, 1030, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const mobile = width <= 1030;
    const trigger = menuButton(page, mobile ? "Open menu" : "Tools");
    await expect(launch).toBeInViewport({ ratio: 1 });
    await expect(trigger).toBeEnabled();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(link("Wallet analysis")).toBeHidden();
    await trigger.press("Enter");
    await expect(menuButton(page, mobile ? "Close menu" : "Tools")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    for (const [name, path] of [
      ["How it works", "/guide/"],
      ["Network", "/network/"],
      ["Privacy", "/privacy/"],
      ["Developers", "/developers/"],
      ["Address inspector", "/inspector/"],
      ["Wallet analysis", "/wallet/"],
      ["Wallet readiness", "/readiness/"],
      ["Migration simulator", "/migration/"],
    ] as const) {
      await expect(link(name)).toBeVisible();
      await expect(link(name)).toHaveAttribute("href", path);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(
      await nav.getByRole("link").evaluateAll((links) =>
        links
          .filter((link) => {
            const { left, right } = link.getBoundingClientRect();
            return left < -1 || right > innerWidth + 1;
          })
          .map((link) => link.textContent),
      ),
    ).toEqual([]);
    await link("Migration simulator").press("Escape");
    await expect(trigger).toBeFocused();
    await expect(link("Migration simulator")).toBeHidden();
  }
});

for (const standalone of [false, true]) {
  const file = pathToFileURL(resolve("apps/web/out/QuantumLens.html")).href;
  const mode = standalone ? "mobile file" : "desktop hosted";
  test(`cross-tool navigation keeps a private draft and clears tool input (${mode})`, async ({
    page,
    context,
  }) => {
    if (standalone) {
      await page.setViewportSize({ width: 390, height: 740 });
      await context.setOffline(true);
    }
    await page.goto(standalone ? file : "/simulator/#shielded-example");
    await page.waitForLoadState("networkidle");
    const start = page.url();
    const calls: string[] = [];
    context.on("request", (request) => {
      if (!request.url().startsWith("blob:")) calls.push(request.url());
    });
    page.on("websocket", (socket) => calls.push(socket.url()));
    await context.setOffline(true);
    const route = (slug: string) => (standalone ? `${file}#${slug}` : `/${slug}/`);
    const draft = page.getByLabel("Amount (optional)");
    const heading = page.getByRole("heading", { level: 1 });
    await draft.fill("0.06354721");

    async function visit(name: string, slug: "wallet" | "migration" | "developers") {
      if (standalone) {
        await menuButton(page, "Open menu").click();
        await expect(page.locator('header a[href]:not([href^="#"])')).toHaveCount(0);
        await expect(mainNav(page).getByText("Network", { exact: true })).toHaveCount(0);
      } else {
        await expect(mainNav(page).getByRole("link", { name: "Network" })).toHaveAttribute(
          "href",
          "/network/",
        );
        if (slug !== "developers") await menuButton(page, "Tools").click();
      }
      await menuButton(page, name).click();
      await expect(page).toHaveURL(route(slug));
      await expect(heading).toBeFocused();
      await expect(page.getByRole("main")).not.toContainText("06354721");
      expect(await page.evaluate(() => JSON.stringify(history.state))).not.toMatch(
        /06354721|92548163/,
      );
    }

    await visit("Wallet analysis", "wallet");
    await page.getByRole("button", { name: "Try an example" }).click();
    await expect(page.locator("#wallet-report")).toBeVisible();
    await visit("Migration simulator", "migration");
    const amount = page.getByLabel("Amount to move");
    await amount.fill("0.92548163");
    await page.goBack();
    await expect(page).toHaveURL(route("wallet"));
    await expect(heading).toBeFocused();
    await expect(page.getByRole("button", { name: "Try an example" })).toBeVisible();
    await expect(page.locator("#wallet-report")).toHaveCount(0);
    await page.goForward();
    await expect(page).toHaveURL(route("migration"));
    await expect(heading).toBeFocused();
    await expect(amount).toHaveValue("1.00");
    await visit("Developers", "developers");
    await page.locator("header").getByRole("button", { name: "Back to simulator" }).click();
    await expect(page).toHaveURL(start);
    await expect(draft).toHaveValue("0.06354721");
    await expect(menuButton(page, standalone ? "Open menu" : "Tools")).toBeFocused();
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    expect(await context.cookies()).toEqual([]);
    expect(calls).toEqual([]);
  });
}

test("opening the public network dashboard keeps the draft isolated in its tab", async ({
  page,
  context,
}) => {
  await page.goto("/simulator/");
  const draft = page.getByLabel("Amount (optional)");
  await draft.fill("0.06721485");
  const link = mainNav(page).getByRole("link", { name: "Network", exact: true });
  await expect(link).toHaveAttribute("target", "_blank");
  const [dashboard] = await Promise.all([context.waitForEvent("page"), link.click()]);
  await expect(dashboard).toHaveURL(/\/network\/$/);
  await expect(dashboard.locator("#net-title")).toBeVisible();
  expect(await dashboard.evaluate(() => window.opener === null && document.referrer === "")).toBe(
    true,
  );
  await expect(dashboard.getByRole("main")).not.toContainText("06721485");
  await dashboard.close();
  await expect(page).toHaveURL(/\/simulator\/$/);
  await expect(draft).toHaveValue("0.06721485");
});
