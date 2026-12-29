import { expect, test } from "@playwright/test";

test("home, example and simulator stay local and agree on the shielded preset", async ({
  page,
  baseURL,
  context,
}) => {
  const issues: string[] = [];
  page.on("pageerror", (error) => issues.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") issues.push(message.text());
  });
  page.on("websocket", (socket) => issues.push(socket.url()));
  page.on("response", (response) => {
    if (response.status() >= 400) issues.push(response.url());
  });
  page.on("request", (request) => {
    if (!request.url().startsWith(`${baseURL}/`) && !request.url().startsWith(`blob:${baseURL}/`))
      issues.push(request.url());
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Know what");
  await expect(page.locator("meta[http-equiv=Content-Security-Policy]")).toHaveAttribute(
    "content",
    /connect-src 'none'/,
  );
  await page.getByRole("button", { name: "Pause animation" }).click();
  await page.getByRole("button", { name: "Play animation" }).click();
  await page.getByRole("link", { name: "Try an example" }).click();
  const report = page.locator(".sample");
  await expect(report.getByText("Public", { exact: true })).toHaveCount(3);
  const recipient = page.getByRole("group", { name: "Send to", exact: true });
  const shielded = recipient.getByRole("button", { name: "Shielded", exact: true });
  await shielded.press("Enter");
  await expect(shielded).toHaveAttribute("aria-pressed", "true");
  await expect(report.getByText("Hidden", { exact: true })).toHaveCount(3);
  await recipient.getByRole("button", { name: "Transparent", exact: true }).click();
  await expect(report.getByText("Public", { exact: true })).toHaveCount(3);
  await shielded.click();
  await page.getByRole("link", { name: "Open this example" }).click();
  await expect(page).toHaveURL(/\/simulator\/#shielded-example$/);
  await expect(page.getByRole("combobox", { name: "Send to" })).toHaveText(/Shielded/);
  await expect(page.getByText("Hidden", { exact: true })).toHaveCount(3);
  await expect(page.getByLabel("Amount (optional)")).toHaveValue("1.50");
  await page.getByRole("link", { name: "QuantumLens home" }).click();
  await expect(page).toHaveURL(`${baseURL}/`);
  await expect(page.locator(".hero-art canvas")).toBeVisible();
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  expect(issues).toEqual([]);
});

test("the small-screen comparison matches all four presets and stays local until opened", {
  tag: "@beta",
}, async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#example");
  await page.waitForLoadState("networkidle");
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await context.setOffline(true);
  const sample = page.locator(".sample");
  const open = sample.getByRole("link", { name: "Open this example" });
  for (const [from, to, states, hash] of [
    ["Shielded", "Transparent", ["Hidden", "Public", "Public", "Public"], ""],
    ["Shielded", "Shielded", ["Hidden", "Hidden", "Hidden", "Public"], "#shielded-example"],
    ["Transparent", "Shielded", ["Public", "Hidden", "Inferable", "Public"], "#shielding-example"],
    ["Transparent", "Transparent", ["Public", "Public", "Public", "Public"], "#public-example"],
  ] as const) {
    for (const [group, name] of [
      ["Send from", from],
      ["Send to", to],
    ]) {
      const option = page
        .getByRole("group", { name: group, exact: true })
        .getByRole("button", { name, exact: true });
      await option.press("Enter");
      await expect(option).toHaveAttribute("aria-pressed", "true");
      await expect(option).toBeFocused();
    }
    await expect(sample.locator("dd")).toHaveText([...states]);
    if (hash === "#shielding-example") {
      await expect(sample.getByRole("status")).toContainText("The sender’s address is public");
    }
    await expect(open).toHaveAttribute("href", `/simulator/${hash}`);
    await expect(sample.locator("dd").nth(2)).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  }
  expect(requests).toEqual([]);
  await context.setOffline(false);
  await open.click();
  await expect(page).toHaveURL(/\/simulator\/#public-example$/);
  await expect(page.getByText("Fully public", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Amount (optional)")).toHaveValue("1.50");
});

test("home offers direct routes by task without opening a menu", { tag: "@beta" }, async ({
  page,
}) => {
  await page.goto("/");
  const choices = page.getByRole("navigation", { name: "More privacy checks" });
  for (const [name, path] of [
    ["Open address inspector", "inspector"],
    ["Review my balances", "wallet"],
    ["Check wallet readiness", "readiness"],
    ["Preview a transfer between pools", "migration"],
  ]) {
    await expect(choices.getByRole("link", { name })).toHaveAttribute("href", `/${path}/`);
  }
});

test("the inferable example opens a matching transparent-to-shielded report", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "See this payment" }).click();
  await expect(page.getByRole("combobox", { name: "Send from" })).toHaveText(/Transparent/);
  await expect(page.getByRole("combobox", { name: "Send to" })).toHaveText(/Shielded/);
  await expect(page.getByText("Inferable", { exact: true })).toBeVisible();
});

test("the local simulator button waits for its navigation handler", async ({ page }) => {
  const scripts = Promise.withResolvers<void>();
  await page.route("**/_next/static/**/*.js", async (route) => {
    await scripts.promise;
    await route.continue();
  });
  const launch = page.getByRole("button", { name: "Open simulator" });
  try {
    await page.goto("/inspector/", { waitUntil: "commit" });
    await expect(launch).toBeDisabled();
  } finally {
    scripts.resolve();
  }
  await launch.click();
  await expect(page).toHaveURL(/\/simulator\/$/);
});

test("inspector opens as a page from home and links to a usable simulator", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Open address inspector" }).click();
  await expect(page).toHaveURL(/\/inspector\/$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Address inspector." })).toBeVisible();
  await page.getByRole("button", { name: "Open simulator" }).click();
  await expect(page).toHaveURL(/\/simulator\/$/);
  await expect(page.getByRole("button", { name: "Simulate transaction" })).toBeEnabled();
});

test("a reduced motion preference pauses the scene and the FAQ supports keyboard navigation", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Play animation" })).toBeVisible();
  const question = page.getByText("Can QuantumLens send a payment?", { exact: true });
  await question.press("Enter");
  await expect(page.getByText(/It cannot access funds/)).toBeVisible();
  await question.press("Space");
  await expect(page.getByText(/It cannot access funds/)).toBeHidden();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download offline simulator" }).click();
  expect((await download).suggestedFilename()).toBe("QuantumLens.html");
});

test("the first frame and main action work without WebGL", async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = new Proxy(getContext, {
      apply(target, self, args) {
        return args[0] === "webgl2" ? null : Reflect.apply(target, self, args);
      },
    });
  });
  await page.goto("/");
  const still = page.locator(".hero-art img");
  await expect(still).toBeVisible();
  expect(await still.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(1488);
  await expect(page.locator(".hero-art canvas")).toBeHidden();
  await page.locator("#overview").getByRole("link", { name: "Open simulator" }).click();
  await expect(page.getByRole("heading", { name: "Transaction privacy simulator" })).toBeVisible();
});

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`landing and simulator entry at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await expect(page.locator(".hero-art canvas")).toBeVisible();
    await expect(page.locator("#overview .ts-button")).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    if (width <= 1030) {
      const nav = page.getByRole("navigation", { name: "Main" });
      const open = nav.getByRole("button", { name: "Open menu" });
      await open.click();
      await page.keyboard.press("Escape");
      await expect(open).toBeFocused();
      await open.click();
      await nav.getByRole("link", { name: "Privacy", exact: true }).click();
      await expect(page).toHaveURL(/\/privacy\/$/);
      await expect(page.locator("#pc-title")).toBeInViewport();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.getByRole("link", { name: "QuantumLens home" }).click();
      await expect(open).toBeVisible();
    }
    await page.locator("#overview .ts-button").click();
    await expect(page).toHaveURL(/\/simulator\/$/);
    await expect(page.getByText("Partially public")).toBeVisible();
  });
}
