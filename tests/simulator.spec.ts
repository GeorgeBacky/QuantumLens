import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type Page, test } from "@playwright/test";

const testAddress = "t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs";
const run = (page: Page) => page.getByRole("button", { name: "Simulate transaction" }).click();
const amount = (page: Page) => page.getByLabel("Amount (optional)");
const choose = async (page: Page, field: string, option: string) => {
  await page.getByRole("combobox", { name: field }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
};

test("offline privacy boundary, address inspector and session reset", async ({
  page,
  context,
  baseURL,
}) => {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on("websocket", (socket) => errors.push(socket.url()));
  page.on("pageerror", (error) => errors.push(error.name));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("/simulator/");
  await page.waitForLoadState("networkidle");
  expect(requests.every((url) => url.startsWith(`${baseURL}/`))).toBe(true);
  await expect(page.locator("meta[http-equiv=Content-Security-Policy]")).toHaveAttribute(
    "content",
    /connect-src 'none'/,
  );
  requests.length = 0;
  await context.setOffline(true);
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page.getByRole("button", { name: "Address inspector" }).click();
  const address = page.getByLabel("Recipient address");
  await address.fill("invalid");
  await page.getByRole("button", { name: "Inspect address" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Invalid or unsupported");
  await address.fill(testAddress);
  await page.getByRole("button", { name: "Inspect address" }).click();
  const inspector = page.getByRole("main");
  await expect(inspector.getByRole("columnheader", { name: /Transparent.*P2PKH/ })).toBeVisible();
  await expect(inspector).not.toContainText(testAddress);
  await expect(address).toHaveValue("");
  await inspector.getByRole("button", { name: "Simulate transparent payment" }).click();
  await expect(page.getByText("Simulation complete")).toBeVisible();
  await amount(page).fill("2,73890201");
  await run(page);
  await expect(page.locator(".flow").getByText("2.73890201 ZEC", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Privacy center" }).click();
  await page.getByRole("button", { name: "Clear session" }).click();
  await expect(amount(page)).toHaveValue("1.50");
  await expect(page.getByText("2.73890201 ZEC")).toHaveCount(0);
  expect(await context.cookies()).toEqual([]);
  expect(
    await page.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
      (await caches.keys()).length,
    ]),
  ).toEqual([0, 0, 0, 0]);
  // Chromium reports local worker blob loads as requests, even offline.
  // Reject every other protocol, including same-origin HTTP and WebSockets.
  expect(requests.filter((url) => !url.startsWith(`blob:${baseURL}/`))).toEqual([]);
  expect(errors).toEqual([]);
});

test("standalone HTML works on first open with no network or server", async ({ page, context }) => {
  const file = pathToFileURL(resolve("apps/web/out/QuantumLens.html")).href;
  const external: string[] = [];
  page.on("request", (req) => {
    if (req.url() !== file && !req.url().startsWith("blob:")) external.push(req.url());
  });
  await context.setOffline(true);
  await page.goto(file);
  await amount(page).fill("12.34");
  await run(page);
  await expect(page.locator(".flow").getByText("12.34 ZEC", { exact: true })).toBeVisible();
  await expect(page.locator(".flow")).toHaveAttribute("data-renderer", "three");
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await page.getByRole("button", { name: "Address inspector" }).click();
  await page.getByLabel("Recipient address").fill(testAddress);
  await page.getByLabel("Recipient address").press("Enter");
  await expect(page.getByRole("main").getByText("P2PKH", { exact: true })).toBeVisible();
  expect(external).toEqual([]);
});

test("changes the draft, reruns, and explains public and inferable values", async ({ page }) => {
  await page.goto("/simulator/");
  await page.getByRole("button", { name: "Swap source and destination" }).click();
  await expect(page.getByText("Previous report")).toBeVisible();
  await run(page);
  await expect(page.getByText("Inferable", { exact: true })).toBeVisible();
  await page.getByText("Transfer amount", { exact: true }).click();
  await expect(page.getByText(/individual|shielded note/)).toBeVisible();
  await choose(page, "Send from", "Shielded");
  await run(page);
  await expect(page.getByText("Hidden", { exact: true })).toHaveCount(3);
  await choose(page, "Send to", "PQ transparent");
  await run(page);
  await expect(page.getByText(/Post-quantum signatures protect/)).toBeVisible();
  await choose(page, "Send from", "Transparent");
  await run(page);
  await expect(page.getByText("Fully public")).toBeVisible();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByText("Partially public")).toBeVisible();
});

test("handles invalid precision and optional amounts, including keyboard use", async ({ page }) => {
  await page.goto("/simulator/");
  await amount(page).fill("0.000000001");
  await amount(page).press("Enter");
  await expect(
    page.getByRole("region", { name: "Payment setup" }).getByRole("alert"),
  ).toBeVisible();
  await expect(amount(page)).toBeFocused();
  await amount(page).fill("");
  await run(page);
  await expect(page.getByText("Simulation complete")).toBeVisible();
  await expect(page.getByText("1.50 ZEC")).toHaveCount(0);
  await page.getByRole("button", { name: "How it works" }).click();
  await expect(page).toHaveURL(/\/guide\/$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator("header").getByRole("button", { name: "Back to simulator" }).click();
  await expect(page.getByRole("button", { name: "How it works" })).toBeFocused();
  await page.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(amount(page)).toHaveValue("1.50");
});

test("expands the local 3D flow, replays it and restores focus", async ({ page }) => {
  await page.goto("/simulator/");
  const expand = page.getByRole("button", { name: "Expand transaction flow" });
  await expect(page.locator(".flow")).toHaveAttribute("data-renderer", "three");
  await expand.click();
  await expect(page.getByRole("dialog").locator("canvas")).toBeVisible();
  await page.getByRole("button", { name: "Replay" }).click();
  await page.keyboard.press("Escape");
  await expect(expand).toBeFocused();
});

test("keeps the simulator usable with WebGL blocked and reduced motion", async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = new Proxy(getContext, {
      apply(target, self, args) {
        return args[0] === "webgl2" ? null : Reflect.apply(target, self, args);
      },
    });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/simulator/");
  await amount(page).fill("12.34");
  await run(page);
  await expect(page.locator(".flow").getByText("12.34 ZEC", { exact: true })).toBeVisible();
  await expect(page.locator(".coin-orb")).toBeVisible();
  await expect(page.locator("canvas")).toBeHidden();
});

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`layout and interaction at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/simulator/");
    await amount(page).fill("20999999.99999999");
    await run(page);
    await expect(
      page.locator(".flow").getByText("20999999.99999999 ZEC", { exact: true }),
    ).toBeVisible();
    const route = page.locator(".report-route");
    if (width <= 820) {
      await expect(route).toBeInViewport();
      await expect(route).toContainText("20999999.99999999 ZEC");
    } else {
      await expect(route).toBeHidden();
    }
    await expect(page.getByRole("heading", { name: "Privacy report" })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  });
}

test("draft separates new choices from the last result and undo restores it", async ({ page }) => {
  await page.goto("/simulator/#shielded-example");
  const report = page.getByRole("region", { name: "Privacy report" });
  await expect(report.getByText("Shielded payment", { exact: true })).toBeVisible();
  await expect(report.getByText("Example", { exact: true })).toBeVisible();
  await amount(page).fill("12.34");
  await choose(page, "Send to", "Transparent");
  await expect(
    page.getByRole("img", { name: "Draft payment from Shielded to Transparent" }),
  ).toBeVisible();
  await expect(report.getByText("Shielded payment", { exact: true })).toBeHidden();
  await report.getByText("Previous report").click();
  await expect(report.getByText("Shielded payment", { exact: true })).toBeVisible();
  await report.getByRole("button", { name: "Undo changes" }).click();
  await expect(report).toBeFocused();
  await expect(amount(page)).toHaveValue("1.50");
  await expect(page.getByRole("combobox", { name: "Send to" })).toHaveText(/Shielded/);
  await expect(report.getByText("Hidden", { exact: true })).toHaveCount(3);
  await expect(report.getByText("Previous report")).toHaveCount(0);
});

test("keyboard users can try one address change, undo it and keep their amount", {
  tag: "@beta",
}, async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/simulator/");
  await expect(amount(page)).toBeEnabled();
  await context.setOffline(true);
  const setup = page.getByRole("region", { name: "Payment setup" });
  const report = page.getByRole("region", { name: "Privacy report" });
  const recipient = setup.getByRole("combobox", { name: "Send to" });
  const suggestion = report.getByRole("button", { name: "Try a shielded recipient" });
  const value = "7.20450003";
  await amount(page).fill(value);
  await amount(page).press("Enter");
  await expect(report).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(suggestion).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(recipient).toBeFocused();
  await expect(recipient).toHaveAccessibleDescription(/Shielded.*Hidden address/);
  await expect(report).toHaveAccessibleDescription(/Recipient.*Transparent.*Shielded/);
  await expect(report).not.toHaveAccessibleDescription(/20450003/);
  await expect(report.getByRole("status")).toHaveText("Draft");
  await expect(amount(page)).toHaveValue(value);
  await amount(page).fill("");
  await expect(report).toHaveAccessibleDescription(/Amount.*Removed/);
  await setup.getByRole("button", { name: "Undo", exact: true }).press("Enter");
  await expect(setup).toBeFocused();
  await expect(amount(page)).toHaveValue(value);
  await expect(recipient).toHaveAccessibleDescription(/Transparent.*Public address/);
  await suggestion.press("Enter");
  await expect(recipient).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(amount(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(report).toBeFocused();
  await expect(report.getByText("Hidden", { exact: true })).toHaveCount(3);
  await expect(amount(page)).toHaveValue(value);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(page.url()).not.toContain(value);
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain(value);
});

test("closing the recipient picker preserves a fast move to the amount field", {
  tag: "@beta",
}, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/simulator/");
  await expect(amount(page)).toBeEnabled();
  const recipient = page.getByRole("combobox", { name: "Send to" });
  // Move focus at the moment the popup closes, before its deferred focus
  // restoration. This models the timing of a fast edit without a sleep.
  await recipient.evaluate((trigger) => {
    const observer = new MutationObserver(() => {
      if (trigger.getAttribute("aria-expanded") !== "false") return;
      observer.disconnect();
      const input = document.querySelector<HTMLInputElement>("#amount");
      input?.focus();
      input?.select();
    });
    observer.observe(trigger, { attributes: true, attributeFilter: ["aria-expanded"] });
  });
  await recipient.click();
  await page.getByRole("option", { name: "PQ transparent", exact: true }).click();
  await expect(recipient).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.type("7");
  await expect(amount(page)).toBeFocused();
  await expect(amount(page)).toHaveValue("7");
});

test("320px keeps visibility hints, long amounts and suggested edits in reach", {
  tag: "@beta",
}, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/simulator/");
  await expect(amount(page)).toBeEnabled();
  await page.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const setup = page.getByRole("region", { name: "Payment setup" });
  const report = page.getByRole("region", { name: "Privacy report" });
  await expect(page.getByRole("button", { name: "Local only" })).toBeInViewport();
  await expect(setup.getByText("Hidden address")).toBeVisible();
  await expect(setup.getByText("Public address")).toBeVisible();
  await choose(page, "Send from", "PQ transparent");
  await choose(page, "Send to", "PQ transparent");
  await amount(page).fill("20999999.99999999");
  await run(page);
  await expect(report.getByText("Fully public")).toBeInViewport();
  await report.getByRole("button", { name: "Try a shielded recipient" }).click();
  const recipient = setup.getByRole("combobox", { name: "Send to" });
  await expect(recipient).toBeFocused();
  await expect(recipient).toBeInViewport({ ratio: 1 });
  await expect(setup.getByRole("button", { name: "Simulate transaction" })).toBeInViewport();
  await expect(amount(page)).toHaveValue("20999999.99999999");
  expect(await amount(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await run(page);
  await expect(report.getByText("Inferable", { exact: true })).toBeInViewport();
  await expect(report).toHaveAccessibleDescription(/work out the amount from the public total/);
  await report.getByRole("button", { name: "Try a shielded sender" }).click();
  await expect(setup.getByRole("combobox", { name: "Send from" })).toBeFocused();
  await expect(amount(page)).toHaveValue("20999999.99999999");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("mobile menu, report context and editing work together", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/simulator/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(button("Simulate transaction")).toBeInViewport({ ratio: 1 });
  await button("Open menu").click();
  await button("How it works").click();
  await expect(page).toHaveURL(/\/guide\/$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator("header").getByRole("button", { name: "Back to simulator" }).click();
  await expect(button("Open menu")).toBeFocused();
  await button("View example report").click();
  await expect(page.getByRole("region", { name: "Privacy report" })).toBeFocused();
  await button("Edit payment").click();
  await expect(page.getByRole("region", { name: "Payment setup" })).toBeFocused();
  await choose(page, "Send to", "Shielded");
  await amount(page).fill("2.50");
  await run(page);
  await expect(page.getByText("Shielded payment", { exact: true })).toBeInViewport();
  await expect(page.locator(".report-route")).toContainText("2.50 ZEC");
  await expect(page.locator(".report-route")).toContainText(/Shielded.*Shielded/);
  await page.getByText("Network fee", { exact: true }).click();
  await expect(page.getByText(/Your wallet sets the fee/)).toBeVisible();
  await button("Edit payment").click();
  await expect(amount(page)).toHaveValue("2.50");
});

test("switches between fixed examples in one tab and discards obsolete details", {
  tag: "@beta",
}, async ({ page }) => {
  await page.goto("/simulator/#shielding-example");
  await expect(page.getByText("Inferable", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Expand transaction flow" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goto("/simulator/#shielded-example");
  await expect(page.getByText("Shielded payment", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.goto("/simulator/#public-example");
  await expect(page.getByText("Fully public", { exact: true })).toBeVisible();
  await amount(page).fill("3.000001");
  await page.goto("/simulator/#shielding-example?amount=5");
  await expect(amount(page)).toHaveValue("3.000001");
  await expect(page.getByRole("combobox", { name: "Send to" })).toHaveText(/Transparent/);
  await page.goto("/simulator/#inspector");
  await expect(page).toHaveURL(/\/inspector\/$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Address inspector." })).toBeVisible();
});
