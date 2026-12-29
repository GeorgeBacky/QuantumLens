import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type Page, test } from "@playwright/test";

const file = pathToFileURL(resolve("apps/web/out/QuantumLens.html")).href;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const result = (page: Page) => page.getByTestId("migration-result");
const amount = (page: Page) => page.getByRole("textbox", { name: "Amount to move" });
const alert = (page: Page) => page.getByRole("main").getByRole("alert");
const historyEntry = (page: Page) =>
  page.evaluate(() => [location.href, history.length, history.state]);

async function expectExample(page: Page) {
  await expect(result(page)).toBeVisible();
  await expect(page.getByLabel("Source pool")).toHaveValue("sapling");
  await expect(page.getByLabel("Source balance")).toHaveValue("1.00");
  await expect(page.getByLabel("Ironwood balance")).toHaveValue("1.50");
  await expect(amount(page)).toHaveValue("1.00");
  await expect(page.getByLabel("Logical actions")).toHaveValue("4");
  await expect(page.getByTestId("migration-fee")).toHaveText("0.00004");
  await expect(page.getByTestId("migration-credit")).toHaveText("0.99996");
  await expect(page.getByTestId("migration-source-after")).toHaveText("0.00");
  await expect(page.getByTestId("migration-ironwood-after")).toHaveText("2.49996");
}

async function disconnect(page: Page) {
  await page.waitForLoadState("networkidle");
  const calls: string[] = [];
  page.context().on("request", (r) => {
    if (!r.url().startsWith("blob:")) calls.push(r.url());
  });
  page.on("websocket", (socket) => calls.push(socket.url()));
  await page.context().setOffline(true);
  return calls;
}

test.use({ reducedMotion: "reduce" });

test("the mobile example connects a fictional move to its privacy details and back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/migration/");
  await expectExample(page);
  const start = button(page, "Try the example");
  await expect(start).toBeInViewport({ ratio: 1 });
  await start.press("Enter");
  const editor = page.getByRole("form", { name: "Example wallet" });
  await expect(editor).toBeFocused();
  await expect(editor).toHaveAccessibleDescription(/two shielded pools.*fictional amounts/);
  const submit = button(page, "Simulate migration");
  await expect(submit).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Tab");
  const source = page.getByLabel("Source pool");
  await expect(source).toBeFocused();
  await source.selectOption("orchard");
  await page.getByLabel("Fee setting").selectOption("8");
  await expect(result(page)).toHaveCount(0);
  await submit.press("Enter");
  await expect(page.getByRole("heading", { name: /Before and after/ })).toBeFocused();
  await expect(page.getByTestId("migration-credit")).toHaveText("0.99992");
  await expect(result(page)).toContainText("Would leave Orchard");
  await expect(result(page)).toContainText("Would reach Ironwood");
  await page.keyboard.press("Tab");
  const details = button(page, "See privacy details");
  await expect(details).toBeFocused();
  await page.keyboard.press("Enter");
  const visibility = page.getByRole("region", { name: "What would be visible?" });
  await expect(visibility).toBeFocused();
  await expect(visibility.getByText("Inferable", { exact: true })).toBeVisible();
  await button(page, "Review balances").press("Enter");
  await expect(page.getByRole("heading", { name: /Before and after/ })).toBeFocused();
  await button(page, "Edit example").press("Enter");
  await expect(editor).toBeFocused();
  await expect(source).toHaveValue("orchard");
  await expect(page.getByLabel("Fee setting")).toHaveValue("8");
});

for (const offline of [false, true]) {
  const mode = offline ? "file" : "hosted";
  const migration = offline ? `${file}#migration` : "/migration/";

  test(`private migration works with a keyboard at 320px (${mode})`, async ({ page, context }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    if (offline) await context.setOffline(true);
    await page.goto(migration);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Migration simulator");
    await expect(page.locator("meta[http-equiv=Content-Security-Policy]")).toHaveAttribute(
      "content",
      /connect-src 'none'/,
    );
    await expectExample(page);
    const calls = await disconnect(page);
    const start = await historyEntry(page);
    const submit = button(page, "Simulate migration");
    await page.getByLabel("Source pool").selectOption("orchard");
    await expect(result(page)).toHaveCount(0);
    await page.getByLabel("Source balance").fill("12345678,90123456");
    await page.getByLabel("Ironwood balance").fill("8654321,09876544");
    await amount(page).fill("0,99999999");
    await page.getByLabel("Logical actions").selectOption("6");
    await submit.press("Enter");
    await expect(page.getByRole("heading", { name: /Before and after/i })).toBeFocused();
    await expect(result(page)).toContainText("Orchard");
    await expect(page.getByTestId("migration-fee")).toHaveText("0.00006");
    await expect(page.getByTestId("migration-credit")).toHaveText("0.99993999");
    await expect(page.getByTestId("migration-source-after")).toHaveText("12345677.90123457");
    await expect(page.getByTestId("migration-ironwood-after")).toHaveText("8654322.09870543");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    expect(await historyEntry(page)).toEqual(start);
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    if (!offline)
      expect(
        await page.evaluate(async () => [
          (await indexedDB.databases()).length,
          (await caches.keys()).length,
        ]),
      ).toEqual([0, 0]);
    await page.getByLabel("Logical actions").selectOption("8");
    await expect(result(page)).toHaveCount(0);
    await submit.click();
    await expect(page.getByTestId("migration-credit")).toHaveText("0.99991999");
    await expect(page.getByRole("heading", { name: /Before and after/i })).toBeFocused();
    for (const invalid of ["0.00008", "0.000080001", "12345678.90123457"]) {
      await amount(page).fill(invalid);
      await expect(amount(page)).toHaveValue(invalid);
      await expect(result(page)).toHaveCount(0);
      await expect(alert(page)).toHaveCount(0);
      await submit.click();
      await expect(alert(page)).toBeVisible();
      await expect(result(page)).toHaveCount(0);
    }
    await button(page, "Reset example").press("Enter");
    await expectExample(page);
    await expect(alert(page)).toHaveCount(0);
    expect(await historyEntry(page)).toEqual(start);
    expect(await context.cookies()).toEqual([]);
    expect(calls).toEqual([]);
  });

  test(`Back preserves the payment draft and Forward forgets the migration (${mode})`, async ({
    page,
    context,
  }) => {
    if (offline) await context.setOffline(true);
    await page.goto(offline ? file : "/simulator/");
    const calls = await disconnect(page);
    const draft = page.getByLabel("Amount (optional)");
    const nav = page.getByRole("navigation", { name: "Main" });
    const tools = nav.getByRole("button", { name: "Tools", exact: true });
    await draft.fill("0.06759124");
    await tools.press("Enter");
    await nav.getByRole("button", { name: "Migration simulator", exact: true }).press("Enter");
    await expect(page).toHaveURL(migration);
    await expectExample(page);
    await expect(page.getByRole("main")).not.toContainText("06759124");
    await amount(page).fill("0.23456789");
    await button(page, "Simulate migration").click();
    await expect(page.getByTestId("migration-credit")).toHaveText("0.23452789");
    expect(JSON.stringify(await historyEntry(page))).not.toMatch(/06759124|23456789|23452789/);
    await button(page, "Back to simulator").click();
    await expect(draft).toHaveValue("0.06759124");
    await expect(tools).toBeFocused();
    await page.goForward();
    await expectExample(page);
    expect(calls).toEqual([]);
  });
}

test("a worker failure removes the previous simulation", async ({ page }) => {
  await page.goto("/migration/");
  await expectExample(page);
  await page.evaluate(() => {
    Object.defineProperty(window, "Worker", { value: undefined });
  });
  await button(page, "Simulate migration").click();
  await expect(alert(page)).toContainText(/worker/i);
  await expect(result(page)).toHaveCount(0);
});

test("editing a balance discards a pending worker reply", async ({ page }) => {
  await page.goto("/migration/");
  await expectExample(page);
  // Hold a real response at the browser boundary until the user invalidates it.
  const pending = await page.evaluateHandle(() => {
    const reply: { deliver?: () => void } = {};
    const NativeWorker = Worker;
    window.Worker = class extends NativeWorker {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        window.Worker = NativeWorker;
        this.addEventListener(
          "message",
          (event) => {
            event.stopImmediatePropagation();
            // WebKit removes worker listeners on termination. Queue the original callback.
            if (this.onmessage) reply.deliver = this.onmessage.bind(this, event);
          },
          { once: true },
        );
      }
    };
    return reply;
  });
  await amount(page).fill("0.25");
  await button(page, "Simulate migration").click();
  await expect.poll(() => pending.evaluate((reply) => !!reply.deliver)).toBe(true);
  await page.getByLabel("Source balance").fill("0.75");
  await pending.evaluate(async (reply) => {
    reply.deliver?.();
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  await expect(result(page)).toHaveCount(0);
  await button(page, "Simulate migration").click();
  await expect(page.getByTestId("migration-source-after")).toHaveText("0.50");
});
