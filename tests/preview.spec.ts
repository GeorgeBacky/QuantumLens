import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";

for (const offline of [false, true]) {
  test(`a delayed wallet review cannot replace the latest edit (${offline ? "file" : "web"})`, async ({
    page,
    context,
  }) => {
    const file = pathToFileURL(resolve("apps/web/out/QuantumLens.html")).href;
    await page.setViewportSize({ width: offline ? 320 : 1280, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (offline) await context.setOffline(true);
    await page.goto(offline ? `${file}#developers` : "/developers/#delayed-reply");
    const lab = page.getByRole("region", { name: "Delayed wallet reply" });
    await expect(lab).toBeVisible();
    await page.waitForLoadState("networkidle");
    if (!offline) await expect(lab).toBeInViewport();
    const calls: string[] = [];
    context.on("request", (r) => {
      if (!r.url().startsWith("blob:")) calls.push(r.resourceType());
    });
    await context.setOffline(true);
    const before = page.url();
    const run = lab.getByRole("button", { name: "Run example" });
    await run.press("Enter");
    await expect(lab.getByRole("status")).toContainText("Latest review kept");
    await expect(lab.getByRole("status")).toContainText("Public");
    await expect(lab.getByRole("status")).toContainText("Hidden");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
      page.viewportSize()?.width,
    );
    await page.evaluate(() => {
      Object.defineProperty(window, "Worker", {
        value: class {
          constructor() {
            throw new Error("Local engine unavailable");
          }
        },
      });
    });
    await lab.getByRole("button", { name: "Run again" }).click();
    await expect(lab.getByRole("status")).toContainText("Example unavailable");
    await expect(lab.getByRole("status")).not.toContainText("Latest review kept");
    await expect(page).toHaveURL(before);
    expect(calls).toEqual([]);
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    expect(await context.cookies()).toEqual([]);
  });
}
