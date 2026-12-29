import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";
import QRCode from "qrcode";

test("the published checksum matches the offline download", async ({ request }) => {
  const response = await request.get("/SHA256SUMS.txt");
  expect(response.ok()).toBe(true);
  const bytes = await readFile("apps/web/out/QuantumLens.html");
  expect(await response.text()).toBe(
    `${createHash("sha256").update(bytes).digest("hex")}  QuantumLens.html\n`,
  );
});
test("the two wallet examples agree with hand-checked visibility", async () => {
  const { execFileSync } = await import("node:child_process");
  const options = { encoding: "utf8" as const };
  const js = execFileSync(process.execPath, ["packages/core/examples/wallet.mjs"], options);
  const native = execFileSync(
    process.execPath,
    ["scripts/cargo.mjs", "run", "--quiet", "--locked", "--example", "wallet"],
    options,
  );
  expect(JSON.parse(js)).toEqual(["hidden", "inferable", "public", "unknown"]);
  expect(JSON.parse(native)).toEqual(JSON.parse(js));
});

test("QR files decode locally and never open links or expose their contents", async ({ page }) => {
  await page.goto("/inspector/");
  await expect(page.getByRole("button", { name: "Open simulator" })).toBeEnabled();
  await page.waitForLoadState("networkidle");
  const requests: string[] = [];
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  const upload = async (data: string) =>
    page.getByLabel("Read QR image").setInputFiles({
      name: "test.png",
      mimeType: "image/png",
      buffer: await QRCode.toBuffer(data),
    });
  await upload("zcash:invalid?amount=10");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("address only");
  await expect(page.locator("#address")).toHaveValue("");
  await upload("t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs");
  await expect(page.getByText("Address cleared", { exact: true })).toBeVisible();
  await expect(page.locator("#address")).toHaveValue("");
  expect(requests).toEqual([]);
});

for (const route of ["/simulator/", pathToFileURL(resolve("apps/web/out/QuantumLens.html")).href]) {
  test(`checks multiple recipients and pool changes locally ${route.slice(0, 5)}`, async ({
    page,
    context,
  }) => {
    await page.goto(route);
    await page.waitForLoadState("networkidle");
    const traffic: string[] = [];
    page.on("request", (r) => {
      if (/^https?:/.test(r.url())) traffic.push(r.url());
    });
    await context.setOffline(true);
    await page.getByRole("button", { name: "Compare payment options" }).click();
    const lab = page.getByRole("region", { name: "Payment details" });
    await lab.getByLabel("Source 1").selectOption("sapling");
    await lab.getByLabel("Recipient 1").selectOption("ironwood");
    await expect(lab.getByTestId("amount-0")).toHaveText("Inferable");
    await lab.getByRole("button", { name: "Add recipient" }).click();
    await lab.getByLabel("Recipient 2", { exact: true }).selectOption("ironwood");
    await expect(lab.getByTestId("amount-0")).toHaveText("Unknown");
    await lab.getByLabel("Recipient 2", { exact: true }).selectOption("transparent");
    await expect(lab.getByTestId("amount-1")).toHaveText("Public");
    await lab.getByRole("button", { name: "Add change" }).click();
    await lab.getByLabel("Change 1", { exact: true }).selectOption("transparent");
    await expect(lab.getByText(/Change address is public/)).toBeVisible();
    expect(traffic).toEqual([]);
  });
}
test("developer example runs the SDK and handles a restricted route", async ({ page }) => {
  await page.goto("/developers/");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Source 1").selectOption("ironwood");
  await page.getByLabel("Recipient 1").selectOption("sapling");
  await expect(page.getByText(/No new funds can enter Sapling/)).toBeVisible();
  await expect(page.locator("pre").filter({ hasText: "restricted" })).toBeVisible();
  await page.getByLabel("Recipient 1").selectOption("transparent");
  await expect(page.getByTestId("amount-0")).toHaveText("Public");
  await page.getByRole("button", { name: "Set as reference" }).click();
  await page.getByLabel("Recipient 1").selectOption("ironwood");
  await expect(page.getByTestId("amount-0")).toHaveText("Hidden");
  await expect(page.getByRole("row", { name: "Amount Hidden Public" })).toBeVisible();
});
test("wallet guide and developer tools fit small screens and keep simulator inputs private", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 710 });
  const scripts = Promise.withResolvers<void>();
  await page.route("**/_next/static/**/*.js", async (route) => {
    await scripts.promise;
    await route.continue();
  });
  const amount = page.getByLabel("Amount (optional)");
  try {
    await page.goto("/simulator/", { waitUntil: "commit" });
    await expect(amount).toBeDisabled();
  } finally {
    scripts.resolve();
  }
  await amount.fill("0.02347189");
  for (const name of ["Developers", "Check wallet support and pool migrations"]) {
    if (name === "Developers") await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      name === "Developers" ? "developers" : "readiness",
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    expect(page.url()).not.toContain("02347189");
    await expect(page.locator("main")).not.toContainText("02347189");
    await page.getByRole("button", { name: "Back to simulator", exact: true }).click();
    await expect(page.getByLabel("Amount (optional)")).toHaveValue("0.02347189");
  }
});
test("wallet checks show missing information and reset", async ({ page }) => {
  await page.goto("/readiness/");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Sync complete").selectOption("yes");
  await expect(page.getByText(/Confirm NU8 support/)).toBeVisible();
  await page.getByRole("button", { name: "Reset checks" }).click();
  await expect(page.getByLabel("Sync complete")).toHaveValue("unknown");
});

test("wallet readiness distinguishes an unknown answer from missing support on mobile", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/readiness/");
  await page.waitForLoadState("networkidle");
  const calls: string[] = [];
  context.on("request", (r) => {
    if (!r.url().startsWith("blob:")) calls.push(r.url());
  });
  await context.setOffline(true);
  const checks = page.locator(".resource-check");
  const sync = checks.getByRole("combobox", { name: "Sync complete", exact: true });
  const next = checks.getByRole("region", { name: "What to check next" });
  await expect(sync).toHaveAccessibleDescription(/latest block/);
  await expect(next).toContainText("Check whether your wallet has finished syncing");
  await sync.selectOption("no");
  await expect(next).toContainText("Wait for sync to finish");
  await sync.selectOption("yes");
  await checks.getByLabel("NU8 support").selectOption("yes");
  await checks.getByLabel("Ironwood payments").selectOption("yes");
  const pq = checks.getByLabel("Receive PQ transparent payments");
  await expect(pq).toHaveAccessibleDescription(/post-quantum/i);
  await pq.selectOption("no");
  await checks.getByRole("button", { name: "View next steps" }).press("Enter");
  await expect(next).toBeFocused();
  await expect(next).toContainText("You marked receiving as unsupported");
  await expect(next).not.toContainText("confirmed all four");
  await pq.selectOption("yes");
  await expect(next).toContainText("confirmed all four");
  await checks.getByRole("button", { name: "Reset checks" }).click();
  await expect(sync).toHaveValue("unknown");
  await expect(next).toContainText("Check whether your wallet has finished syncing");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  expect(calls).toEqual([]);
});
test("private inputs only accept edits once their handlers are attached", async ({ page }) => {
  for (const [path, controls] of [
    ["/inspector/", ["#address", 'input[type="file"]']],
    ["/wallet/", ['input[type="radio"]', 'input[type="file"]', ".hero-actions button"]],
    ["/readiness/", [".resource-check select"]],
    ["/developers/", [".lab-group select"]],
  ] as const) {
    let resume!: () => void;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const chunks = "**/_next/static/chunks/*.js";
    await page.route(chunks, async (route) => {
      await gate;
      await route.continue();
    });
    try {
      await page.goto(path, { waitUntil: "commit" });
      for (const selector of controls) {
        await expect(page.locator(selector).first()).toBeDisabled();
        await expect(page.locator(`${selector}:enabled`)).toHaveCount(0);
      }
    } finally {
      resume();
    }
    await page.waitForLoadState("load");
    await page.unroute(chunks);
    for (const selector of controls) await expect(page.locator(selector).first()).toBeEnabled();
    if (path === "/inspector/") {
      await page.locator("#address").fill("fictional");
      await expect(page.getByRole("button", { name: "Inspect address" })).toBeEnabled();
    }
  }
});

test("Sapling cannot be funded by a transparent input alone", async ({ page }) => {
  await page.goto("/inspector/");
  await page.waitForLoadState("networkidle");
  await page
    .locator("#address")
    .fill("zs1z7rejlpsa98s2rrrfkwmaxu53e4ue0ulcrw0h4x5g8jl04tak0d3mm47vdtahatqrlkngh9slya");
  await page.getByRole("button", { name: "Inspect address" }).click();
  await page
    .locator(".inspect-source label")
    .filter({ has: page.getByRole("radio", { name: "Transparent", exact: true }) })
    .click();
  await expect(page.getByRole("button", { name: "Simulate shielded payment" })).toBeDisabled();
});
