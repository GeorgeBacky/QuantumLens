import { expect, test } from "@playwright/test";

function sample(time = Date.now()) {
  return {
    observedAt: time,
    delayed: false,
    height: 3725001,
    transactions24h: 8201,
    blocks24h: 3460,
    pending: 0,
    total: 17000000,
    shielded: 4000000,
    pools: { ironwood: 3500000, sapling: 230000, orchard: 260000, sprout: 10000 },
    deltas: { ironwood: 100, sapling: -1, orchard: -60, sprout: 0, shielded: 39 },
    days: Array.from({ length: 30 }, (_, i) => ({
      date: new Date(time - (30 - i) * 86400000).toISOString().slice(0, 10),
      incoming: 400 + i * 10,
      outgoing: 500,
    })),
    blocks: Array.from({ length: 12 }, (_, i) => ({
      height: 3725001 - i,
      time: time - (i + 1) * 30000,
      transactions: 4,
      bytes: 2530,
    })),
  };
}
test("the public page reads only anonymous same-host summaries and leaves private tools sealed", async ({
  page,
  baseURL,
  context,
}) => {
  const requests: string[] = [];
  if (!baseURL) throw new Error("Missing test server URL");
  await context.addCookies([{ name: "sentinel", value: "test", url: baseURL }]);
  await page.route("**/network/summary.json", async (route) => {
    const req = route.request();
    const headers = await req.allHeaders();
    expect(headers.cookie).toBeUndefined();
    expect(headers.referer).toBeUndefined();
    expect(req.method()).toBe("GET");
    requests.push(req.url());
    await route.fulfill({ json: sample() });
  });
  const external: string[] = [];
  page.on("request", (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(`${baseURL}/`)) external.push(r.url());
  });
  await page.goto("/");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Network", exact: true })
    .click({ timeout: 3000 });
  await expect(page).toHaveURL(/\/network\/$/);
  await expect(page.getByTestId("height")).toHaveText("3,725,001");
  await expect(page.getByText("23.53%", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "7 days", exact: true }).click();
  await expect(
    page.getByRole("group", { name: "Daily shielded flows" }).getByRole("button"),
  ).toHaveCount(7);
  await page.getByRole("button", { name: "Show all 12 blocks" }).click();
  await expect(page.locator("#blocks tbody tr")).toHaveCount(12);
  await page.getByRole("button", { name: "Pause updates" }).click();
  await expect(page.getByText("Paused", { exact: true })).toBeVisible();
  expect(requests).toEqual([`${baseURL}/network/summary.json`]);
  expect(external).toEqual([]);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  await page.getByRole("link", { name: "Open simulator" }).click();
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
    "content",
    /connect-src 'none'/,
  );
});
function withHistory() {
  const data = sample(Date.parse("2026-12-28T13:00:00Z"));
  return {
    ...data,
    tip: { height: data.height, branch: "42E13092", observedAt: data.observedAt },
    saplingHistory: Array.from({ length: 90 }, (_, i) => ({
      date: new Date(data.observedAt - (90 - i) * 86400000).toISOString().slice(0, 10),
      balance: 260000 - i * 100,
    })).filter((_, i) => i !== 88),
  };
}
test("reviewed upgrades compare the provider's branch at its own height and update after a conflict", async ({
  page,
}) => {
  const data = withHistory();
  await page.clock.setFixedTime(data.observedAt);
  const sent: string[] = [];
  await page.route("**/network/summary.json", (route) => {
    sent.push(route.request().url());
    return route.fulfill({ json: data });
  });
  await page.goto("/network/");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Upgrades" })
    .click({ timeout: 2000 });
  const upgrades = page.locator("#upgrades");
  await expect(upgrades.getByText(/matches NU8/)).toBeVisible();
  await expect(upgrades.getByText(/0x42E13092/).first()).toBeVisible();
  await expect(upgrades.getByRole("link", { name: /ZIP 280/ })).toHaveAttribute(
    "href",
    "https://zips.z.cash/zip-0280",
  );
  await upgrades.getByRole("radio", { name: /NU6.3/ }).check();
  await expect(upgrades.getByRole("heading", { name: /Ironwood/ })).toBeVisible();
  await upgrades.getByRole("radio", { name: /NU6.3/ }).press("ArrowLeft");
  await expect(upgrades.getByRole("radio", { name: /NU7/ })).toBeChecked();
  await expect(upgrades.getByText(/25 seconds/)).toBeVisible();
  expect(sent).toHaveLength(1);
  data.tip.branch = "77190AD9";
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(upgrades.getByText(/differs from/)).toBeVisible();
  await expect(upgrades.getByRole("radio", { name: /NU7/ })).toBeChecked();
  data.tip.height = 3684999;
  data.height = 3685001;
  data.blocks = [];
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(upgrades.getByText(/matches NU7/)).toBeVisible();
  await page.getByRole("button", { name: "Pause updates" }).click();
  await expect(upgrades.getByText(/matches NU7/)).toHaveCount(0);
});
test("a node reading ages out even when the main snapshot remains fresh", async ({ page }) => {
  const data = withHistory();
  data.tip.observedAt -= 355000;
  // Loading the browser must not consume the tip's last five seconds of freshness.
  await page.clock.install({ time: new Date(data.observedAt - 60000) });
  await page.clock.pauseAt(new Date(data.observedAt));
  await page.route("**/network/summary.json", (route) => route.fulfill({ json: data }));
  await page.goto("/network/#upgrades");
  await expect(page.locator(".tip-reading")).toContainText("matches NU8");
  await page.clock.fastForward(11000);
  await expect(page.locator(".tip-reading")).toContainText("Branch reading unavailable");
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
});
test("the Sapling history has calendar spacing, keyboard access and no lookups while browsing", async ({
  page,
}) => {
  const data = withHistory();
  await page.clock.setFixedTime(data.observedAt);
  const external: string[] = [];
  const calls: string[] = [];
  page.on("request", (r) => {
    if (!/^https?:/.test(r.url())) return;
    if (new URL(r.url()).hostname !== "127.0.0.1") external.push(r.url());
    if (["fetch", "xhr"].includes(r.resourceType())) calls.push(new URL(r.url()).pathname);
  });
  await page.route("**/network/summary.json", (route) => route.fulfill({ json: data }));
  await page.goto("/network/#upgrades");
  const slider = page.getByRole("slider", { name: "Sapling balance by day" });
  await expect(slider).toHaveAttribute("aria-valuetext", /27 Dec 2026.*251,100 ZEC/, {
    timeout: 2000,
  });
  await page.context().setOffline(true);
  await slider.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuetext", /26 Dec 2026.*No reading/);
  await slider.press("Home");
  await expect(slider).toHaveAttribute("aria-valuetext", /28 Nov 2026/);
  await page
    .getByRole("group", { name: "Sapling history period" })
    .getByRole("button", { name: "90 days" })
    .click();
  await slider.press("Home");
  await expect(slider).toHaveAttribute("aria-valuetext", /29 Sept? 2026.*260,000 ZEC/);
  await page.getByRole("button", { name: "Go to NU8 activation day" }).click();
  await expect(slider).toHaveAttribute("aria-valuetext", /17 Dec 2026/);
  expect(external).toEqual([]);
  expect(calls).toEqual(["/network/summary.json"]);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});
test("phone links stay on upgrades after charts load and the node text fits", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const data = withHistory();
  await page.clock.setFixedTime(data.observedAt);
  let release = () => {};
  const loading = new Promise<void>((complete) => {
    release = complete;
  });
  await page.route("**/network/summary.json", async (route) => {
    await loading;
    await route.fulfill({ json: data });
  });
  await page.goto("/network/#upgrades");
  const section = page.locator("#upgrades");
  await expect(section.getByRole("heading", { name: "Network upgrades." })).toBeInViewport();
  release();
  await expect(section.getByText(/matches NU8/)).toBeVisible();
  await expect(section.getByRole("heading", { name: "Network upgrades." })).toBeInViewport();
  await expect
    .poll(async () => Math.abs((await section.boundingBox())?.y ?? Infinity), { timeout: 1500 })
    .toBeLessThan(3);
  const textBox = await section.locator(".tip-reading").boundingBox();
  if (!textBox) throw new Error("Missing branch reading");
  expect(textBox.x + textBox.width).toBeLessThanOrEqual(390);
});
test("unavailable live data leaves the sourced timeline usable", async ({ page }) => {
  await page.route("**/network/summary.json", (route) => route.fulfill({ status: 503 }));
  await page.goto("/network/#upgrades");
  const upgrades = page.locator("#upgrades");
  await expect(upgrades.getByText(/Branch reading unavailable/)).toBeVisible({ timeout: 2000 });
  await expect(upgrades.getByRole("radio", { name: /NU8/ })).toBeChecked();
  await expect(upgrades.getByRole("link", { name: "Check wallet readiness" })).toHaveAttribute(
    "href",
    "/readiness/",
  );
  await expect(page.getByRole("slider")).toHaveCount(0);
});
test("phone users can inspect individual dates without aiming at thin bars", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.route("**/network/summary.json", (route) => route.fulfill({ json: sample() }));
  await page.goto("/network/");
  await expect(page.getByRole("link", { name: "Open simulator" })).toBeVisible({ timeout: 1500 });
  await expect(page.getByRole("button", { name: "7 days", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.locator("#flows").getByRole("button", { name: "30 days", exact: true }).click();
  await page.getByRole("button", { name: "Previous day" }).click();
  await expect(
    page.getByRole("group", { name: "Daily shielded flows" }).getByRole("button").nth(28),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Next day" }).click();
  await expect(page.getByRole("button", { name: "Next day" })).toBeDisabled();
  await page.getByRole("button", { name: "In & out" }).click();
  await expect(page.getByText(/Incoming ZEC appears/)).toBeVisible();
});
test("static hosts can serve validated text and pause stops the refresh timer", async ({
  page,
}) => {
  let requests = 0;
  await page.clock.install();
  await page.route("**/network/summary.json", (route) => {
    requests++;
    return route.fulfill({
      contentType: "text/plain",
      body: JSON.stringify({ ...sample(), height: 3725000 + requests }),
    });
  });
  await page.goto("/network/");
  await expect(page.getByTestId("height")).toHaveText("3,725,001", { timeout: 3000 });
  await page.getByRole("button", { name: "Pause updates" }).click();
  await page.clock.fastForward(125000);
  expect(requests).toEqual(1);
  await page.getByRole("button", { name: "Resume updates" }).click();
  await expect(page.getByTestId("height")).toHaveText("3,725,002");
  await page.clock.fastForward(61000);
  await expect(page.getByTestId("height")).toHaveText("3,725,003");
});
test("failures keep the previous height and recovery requires a fresh observation", async ({
  page,
}) => {
  let mode = 0;
  await page.route("**/network/summary.json", (route) =>
    mode === 0
      ? route.fulfill({ status: 503 })
      : mode === 2
        ? route.fulfill({ json: { height: 42 } })
        : route.fulfill({ json: sample(Date.now() - (mode === 1 ? 900000 : 0)) }),
  );
  await page.goto("/network/");
  await expect(page.getByText("Unavailable", { exact: true })).toBeVisible({ timeout: 3000 });
  mode = 1;
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(page.getByText("Delayed", { exact: true })).toBeVisible();
  mode = 2;
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(page.getByText(/last good snapshot/)).toBeVisible();
  await expect(page.getByTestId("height")).toHaveText("3,725,001");
  mode = 3;
  await page.getByRole("button", { name: "Refresh data" }).click();
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
});
for (const width of [320, 390, 768, 1024, 1440])
  test(`responsive chart and block table ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.clock.setFixedTime(withHistory().observedAt);
    await page.route("**/network/summary.json", (route) => route.fulfill({ json: withHistory() }));
    await page.goto("/network/");
    await expect(page.getByTestId("height")).toHaveText("3,725,001", { timeout: 3000 });
    await page.locator("#flows").getByRole("button", { name: "30 days", exact: true }).click();
    const last = page
      .getByRole("group", { name: "Daily shielded flows" })
      .getByRole("button")
      .last();
    await last.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(
      page.getByRole("group", { name: "Daily shielded flows" }).getByRole("button").nth(28),
    ).toBeFocused();
    await expect(page.locator("#blocks tbody tr")).toHaveCount(5);
    await page.getByRole("button", { name: "90 days", exact: true }).click();
    await page.getByRole("radio", { name: /NU6.3/ }).check();
    await expect(page.locator("#upgrades").getByRole("link", { name: /ZIP 258/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
