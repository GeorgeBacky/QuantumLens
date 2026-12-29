import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce" });

test("the keyboard stays in navigation when the layout changes or the active tool is chosen", async ({
  page,
}) => {
  await page.goto("/inspector/");
  const nav = page.getByRole("navigation", { name: "Main", exact: true });
  const tools = nav.getByRole("button", { name: "Tools", exact: true });
  const menu = nav.getByRole("button", { name: "Open menu" });
  const inspector = nav.getByRole("button", { name: "Address inspector" });
  await expect(tools).toBeEnabled();
  await tools.press("Enter");
  await page.keyboard.press("Tab");
  await expect(inspector).toBeFocused();
  await page.setViewportSize({ width: 390, height: 700 });
  await expect(menu).toBeFocused();
  await menu.press("Enter");
  await page.keyboard.press("Tab");
  await expect(inspector).toBeFocused();
  await expect(inspector).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Enter");
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(tools).toBeFocused();
  const address = page.getByRole("textbox", { name: "Recipient address" });
  await address.focus();
  await page.setViewportSize({ width: 390, height: 700 });
  await expect(menu).toBeVisible();
  await expect(address).toBeFocused();
});

test("skip navigation reaches the simulator and a focused report describes the current outcome", async ({
  page,
}) => {
  await page.goto("/simulator/");
  const amount = page.getByRole("textbox", { name: "Amount (optional)" });
  const report = page.getByRole("region", { name: "Privacy report" });
  await expect(amount).toBeEnabled();
  await page.keyboard.press("Tab");
  await expect(page.getByText("Skip to content", { exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await expect(amount).toHaveAccessibleDescription("ZEC");
  const headingsAtFocus = await report.evaluateHandle((region) => {
    const headings: string[] = [];
    region.addEventListener("focus", () =>
      headings.push(region.querySelector("h3")?.textContent ?? ""),
    );
    return headings;
  });
  await amount.fill("0.40593017");
  await expect(report).toHaveAccessibleDescription(/payment has changed/i);
  await amount.press("Enter");
  await expect(report).toBeFocused();
  await expect(report).not.toHaveCSS("outline-style", "none");
  await expect(report).toHaveAccessibleDescription(/Partially public.*recipient/i);
  await expect(report).not.toHaveAccessibleDescription(/40593017/);
  await expect(report.getByRole("status")).not.toContainText("40593017");
  await amount.fill("1");
  await report.getByRole("button", { name: "Undo changes" }).press("Enter");
  await expect(report).toBeFocused();
  expect(await headingsAtFocus.jsonValue()).toEqual(["Partially public", "Partially public"]);
});

test("repeated address errors return to the field and the result announces only the inspection", async ({
  page,
}) => {
  await page.goto("/inspector/");
  const address = page.getByRole("textbox", { name: "Recipient address" });
  const submit = page.getByRole("button", { name: "Inspect address", exact: true });
  await expect(page.getByRole("button", { name: "Tools", exact: true })).toBeEnabled();
  await address.fill("zcash:fictional?amount=0.92100631");
  for (let attempt = 0; attempt < 2; attempt++) {
    await address.press("Tab");
    await expect(submit).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(address).toBeFocused();
    await expect(address).toHaveAccessibleDescription(/payment link.*Never enter/);
    await expect(address).not.toHaveAccessibleDescription(/fictional|92100631/);
  }
  // Public zcash_address test vector.
  await address.fill("t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs");
  await address.press("Enter");
  const result = page.getByRole("region", { name: "Transparent address", exact: true });
  await expect(result).toBeFocused();
  await expect(result).toHaveAccessibleDescription(/Address cleared.*Mainnet.*transparent/);
  await expect(result).not.toHaveAccessibleDescription(/Hsc1LR8/);
});

test.describe("small touch screen", () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 640 } });
  test("migration errors keep units, label and correction together", async ({ page }) => {
    await page.goto("/migration/");
    await expect(page.getByTestId("migration-result")).toBeVisible();
    const amount = page.getByRole("textbox", { name: "Amount to move" });
    const submit = page.getByRole("button", { name: "Simulate migration" });
    await expect(amount).toHaveAccessibleDescription(/ZEC.*includes the fee/);
    await amount.fill("0.00004");
    await submit.tap();
    await expect(amount).toBeFocused();
    await expect(amount).toHaveAccessibleDescription(/ZEC.*greater than the example fee/);
    await expect(page.getByText("Amount to move", { exact: true })).toBeInViewport({ ratio: 1 });
    await amount.fill("0.25467392");
    await amount.press("Enter");
    const result = page.getByRole("heading", { name: /Before and after/ });
    await expect(result).toBeFocused();
    await expect(result).not.toHaveCSS("outline-style", "none");
    await expect(result).toHaveAccessibleDescription(/blockchain shows the fee/);
    await expect(result).not.toHaveAccessibleDescription(/25467392|25463392/);
  });
});
