import { expect, type Page, test } from "@playwright/test";
import QRCode from "qrcode";

// zcash_address test vectors, never real user data.
const unified =
  "u1pg2aaph7jp8rpf6yhsza25722sg5fcn3vaca6ze27hqjw7jvvhhuxkpcg0ge9xh6drsgdkda8qjq5chpehkcpxf87rnjryjqwymdheptpvnljqqrjqzjwkc2ma6hcq666kgwfytxwac8eyex6ndgr6ezte66706e3vaqrd25dzvzkc69kw0jgywtd0cmq52q5lkw6uh7hyvzjse8ksx";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const input = (page: Page) => page.getByLabel("Recipient address", { exact: true });
const sender = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });
const chooseSender = (page: Page, name: string) =>
  page
    .locator(".inspect-source label")
    .filter({ has: sender(page, name) })
    .click();
const inspect = async (page: Page, address: string) => {
  await input(page).fill(address);
  await input(page).press("Enter");
  await expect(page.getByText("Address cleared", { exact: true })).toBeVisible();
  await expect(input(page)).toHaveValue("");
};

test("the small-screen example leads straight to a keyboard comparison", { tag: "@beta" }, async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/inspector/");
  await page.waitForLoadState("networkidle");
  const example = button(page, "Try an example");
  await expect(example).toBeInViewport({ ratio: 1 });
  await input(page).press("Tab");
  await expect(example).toBeFocused();
  await page.keyboard.press("Enter");
  const comparison = page.getByRole("region", { name: "Unified address" });
  await expect(comparison).toBeFocused();
  await expect(comparison).toHaveAccessibleDescription(/Example.*wallet chooses/);
  await expect(comparison).toContainText("The shielded option hides the amount within one pool.");
  const simulate = button(page, "Simulate shielded payment");
  await expect(simulate).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Tab");
  await expect(sender(page, "Shielded")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(sender(page, "Transparent")).toBeChecked();
  await expect(comparison.getByText("Inferable", { exact: true })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(simulate).toBeFocused();
  await expect(simulate).toHaveAccessibleDescription(/only the payment types.*No funds move/);
  await button(page, "Check your address").press("Enter");
  await expect(input(page)).toBeFocused();
  await input(page).fill(unified);
  await expect(example).toHaveCount(0);
  await expect(button(page, "Inspect address")).toBeEnabled();
  await expect(comparison).toHaveCount(0);
});

test("an unreadable QR image can be dismissed without retaining a previous result", {
  tag: "@beta",
}, async ({ page }) => {
  await page.goto("/inspector/");
  await page.waitForLoadState("networkidle");
  await inspect(page, "t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs");
  const file = page.getByLabel("Read QR image");
  await expect(file).toHaveAccessibleDescription(/PNG or JPEG up to 6 MB/);
  await file.setInputFiles({
    name: "broken.png",
    mimeType: "image/png",
    buffer: Buffer.from("invalid image"),
  });
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(input(page)).toBeFocused();
  await input(page).press("Tab");
  await expect(button(page, "Start over")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveValue("");
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  await expect(button(page, "Try an example")).toBeEnabled();
  await expect(page.getByRole("region", { name: "Transparent address" })).toHaveCount(0);
});

test("QR dimensions are checked before the browser decodes pixels", { tag: "@beta" }, async ({
  page,
}) => {
  await page.goto("/inspector/");
  await expect(page.getByLabel("Read QR image")).toBeEnabled();
  const decodes = await page.evaluateHandle(() => {
    const calls = { count: 0 };
    window.createImageBitmap = async () => {
      calls.count++;
      throw new Error("Synthetic decoder");
    };
    return calls;
  });
  // Header fragments only. Both describe 4097 × 4096 pixels.
  const png = Buffer.from("89504e470d0a1a0a0000000d494844520000100100001000", "hex");
  const jpeg = Buffer.from("ffd8ffe000040000ffc2000b081000100101011100", "hex");
  for (const [mimeType, buffer] of [
    ["image/png", png],
    ["image/jpeg", jpeg],
    ["image/jpeg", await QRCode.toBuffer("example")],
  ] as const) {
    await page.getByLabel("Read QR image").setInputFiles({
      name: "example-qr",
      mimeType,
      buffer,
    });
    await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
    await button(page, "Start over").click();
  }
  expect(await decodes.evaluate((calls) => calls.count)).toBe(0);
});

test("a local JPEG QR returns only the address classification", { tag: "@beta" }, async ({
  page,
  context,
}) => {
  await page.goto("/inspector/");
  await expect(page.getByLabel("Read QR image")).toBeEnabled();
  await context.setOffline(true);
  const jpeg = await page.evaluate(
    async (source) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext("2d")?.drawImage(image, 0, 0);
      return canvas.toDataURL("image/jpeg", 0.95);
    },
    await QRCode.toDataURL(unified, { scale: 6 }),
  );
  const file = page.getByLabel("Read QR image");
  await file.setInputFiles({
    name: "example-qr.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(jpeg.slice(jpeg.indexOf(",") + 1), "base64"),
  });
  await expect(page.getByText("Address cleared", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Unified address" })).toBeFocused();
  await expect(input(page)).toHaveValue("");
  await expect(file).toHaveValue("");
  await expect(page.getByRole("main")).not.toContainText(unified);
  expect(page.url()).not.toContain(unified);
});

test("leaving the inspector during a QR file read cancels the pending decode", {
  tag: "@beta",
}, async ({ page }) => {
  await page.goto("/inspector/");
  const leave = button(page, "Open simulator");
  await expect(leave).toBeEnabled();
  await expect(page.getByLabel("Read QR image")).toBeEnabled();
  const read = await page.evaluateHandle(() => {
    const result = { started: false, decoded: false, resume: () => {} };
    const held = new Promise<void>((resolve) => {
      result.resume = resolve;
    });
    const original = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function () {
      Blob.prototype.arrayBuffer = original;
      const bytes = await original.call(this);
      result.started = true;
      await held;
      return bytes;
    };
    window.createImageBitmap = async () => {
      result.decoded = true;
      throw new Error("Unexpected decode");
    };
    return result;
  });
  await page.getByLabel("Read QR image").setInputFiles({
    name: "example.png",
    mimeType: "image/png",
    buffer: await QRCode.toBuffer("example"),
  });
  await expect.poll(() => read.evaluate((state) => state.started)).toBe(true);
  await leave.click();
  await expect(page.getByLabel("Amount (optional)")).toBeEnabled();
  await read.evaluate(async (state) => {
    state.resume();
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
  expect(await read.evaluate((state) => state.decoded)).toBe(false);
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
});

test("a Unified Address offers a live comparison and hands off only the selected types", async ({
  page,
  context,
}) => {
  await page.goto("/simulator/");
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  await page.getByLabel("Amount (optional)").fill("3.045");
  await button(page, "Inspect address").click();
  await expect(page).toHaveURL(/\/inspector\/$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const panel = page.locator("#inspector-main");
  await expect(input(page)).toBeFocused();
  await inspect(page, unified);
  await expect(panel.getByRole("heading", { name: "Unified address" })).toBeInViewport();
  await expect(panel.locator("#comparison")).toBeFocused();
  await expect(panel.getByText("Orchard · Sapling")).toBeVisible();
  await expect(panel.getByText("P2PKH", { exact: true })).toBeVisible();
  await expect(panel.getByText("Example", { exact: true })).toHaveCount(0);
  await expect(panel.getByRole("row", { name: /Amount/ })).toHaveText(/AmountHiddenPublic/);
  await chooseSender(page, "Transparent");
  await expect(panel.getByRole("row", { name: /Amount/ })).toHaveText(/AmountInferablePublic/);
  await expect(panel.getByText(/work out the amount/)).toBeVisible();
  await button(page, "Simulate shielded payment").click();
  await expect(panel).toBeHidden();
  const report = page.getByRole("region", { name: "Privacy report" });
  await expect(report.getByText("Inferable", { exact: true })).toBeVisible();
  await expect(report).toBeFocused();
  await expect(page.getByRole("combobox", { name: "Send from" })).toHaveText(/Transparent/);
  await expect(page.getByRole("combobox", { name: "Send to" })).toHaveText(/Shielded/);
  await expect(page.getByLabel("Amount (optional)")).toHaveValue("3.045");
  expect(page.url()).not.toContain(unified);
  await expect(page.locator("body")).not.toContainText(unified);
  await button(page, "Inspect address").click();
  await expect(input(page)).toHaveValue("");
  await button(page, "Try an example").click();
  await expect(sender(page, "Transparent")).toBeChecked();
  await chooseSender(page, "Shielded");
  await button(page, "Back to simulator").click();
  await expect(button(page, "Inspect address")).toBeFocused();
  await expect(page.getByRole("combobox", { name: "Send from" })).toHaveText(/Transparent/);
});

test("restricted cases explain why and allow another address with a clean form", async ({
  page,
}) => {
  await page.goto("/simulator/#inspector");
  await expect(page).toHaveURL(/\/inspector\/$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const panel = page.locator("#inspector-main");
  await inspect(page, "tm9iMLAuYMzJ6jtFLcA7rzUmfreGuKvr7Ma");
  await expect(panel.getByText("Testnet")).toBeVisible();
  await expect(panel.getByText("Simulation unavailable")).toBeVisible();
  await expect(panel.getByRole("table")).toHaveCount(0);
  await button(page, "Check another").click();
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveValue("");
  await inspect(page, "tex1s2rt77ggv6q989lr49rkgzmh5slsksa9khdgte");
  await expect(panel.getByText("Transparent funds required")).toBeVisible();
  await expect(panel.getByRole("button", { name: /Simulate/ })).toHaveCount(0);
  await button(page, "Check another").click();
  await inspect(
    page,
    "zs1z7rejlpsa98s2rrrfkwmaxu53e4ue0ulcrw0h4x5g8jl04tak0d3mm47vdtahatqrlkngh9slya",
  );
  await expect(panel.getByText("Sapling address")).toBeVisible();
  await expect(panel.getByRole("button", { name: /Simulate/ })).toHaveCount(1);
  await expect(panel.getByText("Hidden", { exact: true })).toHaveCount(3);
  await panel.getByText("What this check covers.").scrollIntoViewIfNeeded();
  await expect(panel.locator("details")).toHaveCount(0);
  await expect(panel.getByText(/can’t verify/)).toBeVisible();
});

test("input errors stay local, and invalid simulation amounts remain editable", async ({
  page,
}) => {
  await page.goto("/simulator/");
  const amount = page.getByLabel("Amount (optional)");
  await amount.fill("0");
  await button(page, "Inspect address").click();
  for (const [text, message] of [
    ["zcash:invalid?amount=10", "payment link"],
    ["u".repeat(2049), "too long"],
    [unified.slice(0, -1), "Invalid or unsupported"],
  ] as const) {
    await input(page).fill(text);
    await input(page).press("Enter");
    await expect(page.getByRole("main").getByRole("alert")).toContainText(message);
    await expect(input(page)).toBeFocused();
    await button(page, "Clear").click();
    await expect(input(page)).toHaveValue("");
  }
  await button(page, "Try an example").click();
  await button(page, "Simulate shielded payment").click();
  await expect(amount).toBeFocused();
  await expect(amount).toHaveValue("0");
  await expect(
    page.getByRole("region", { name: "Payment setup" }).getByRole("alert"),
  ).toContainText("positive amount");
});

for (const width of [320, 390, 568, 768, 1024, 1440]) {
  test(`example comparison and simulation at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 720 : 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.getByRole("button", { name: width <= 1030 ? "Open menu" : "Tools" }).click();
    await nav.getByRole("link", { name: "Address inspector", exact: true }).click();
    await button(page, "Try an example").click();
    await expect(page).toHaveURL(/\/inspector\/$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const panel = page.locator("#inspector-main");
    await expect(panel.getByText("Example", { exact: true })).toBeVisible();
    await expect(panel.getByRole("table")).toBeInViewport();
    await button(page, "Simulate shielded payment").scrollIntoViewIfNeeded();
    await expect(button(page, "Simulate shielded payment")).toBeInViewport({ ratio: 1 });
    await chooseSender(page, "PQ transparent");
    await expect(panel.getByText("Inferable", { exact: true })).toBeVisible();
    await expect(panel.getByText(/work out the amount/)).toBeVisible();
    await panel.locator("#options").scrollIntoViewIfNeeded();
    await expect(panel.locator("#options")).toBeInViewport();
    await expect(panel.locator("#options h3")).toHaveCount(2);
    await button(page, "Compare again").click();
    await expect(panel.locator("#comparison")).toBeFocused();
    const overflows = await panel.evaluate((el) =>
      [
        document.documentElement,
        ...el.querySelectorAll(".hero-message, textarea, .inspect-spread, th, td, label, button"),
      ]
        .filter(
          (e) =>
            e.scrollWidth > e.clientWidth + 1 ||
            e.getBoundingClientRect().right > innerWidth + 1 ||
            e.getBoundingClientRect().left < -1,
        )
        .map((e) => [e.tagName, e.className, e.scrollWidth, e.clientWidth]),
    );
    expect(overflows).toEqual([]);
    await chooseSender(page, "Shielded");
    await button(page, "Simulate shielded payment").click();
    await expect(page.getByText("Shielded payment", { exact: true })).toBeInViewport();
  });
}

test("public inspector checks offline, uses keyboard controls and never stores or sends an address", async ({
  page,
  context,
}) => {
  const outgoing: string[] = [];
  const issues: string[] = [];
  page.on("pageerror", (error) => issues.push(error.message));
  page.on("websocket", (socket) => outgoing.push(socket.url()));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/inspector/");
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveTitle("Address inspector | QuantumLens");
  await expect(button(page, "Play animation")).toBeVisible();
  await button(page, "Play animation").click();
  await button(page, "Pause animation").click();
  await context.setOffline(true);
  page.on("request", (r) => {
    if (!r.url().startsWith("blob:")) outgoing.push(r.url());
  });
  await input(page).fill(unified);
  await expect(page.getByRole("table")).toHaveCount(0);
  await button(page, "Inspect address").click();
  await expect(page.locator("#comparison")).toBeFocused();
  await expect(input(page)).toHaveValue("");
  await expect(page.getByRole("table")).toBeInViewport();
  await sender(page, "Shielded").focus();
  await page.keyboard.press("ArrowRight");
  await expect(sender(page, "Transparent")).toBeChecked();
  await expect(page.getByRole("row", { name: /Amount/ })).toHaveText(/AmountInferablePublic/);
  await button(page, "Simulate shielded payment").click();
  await expect(page).toHaveURL(/\/simulator\/$/);
  await expect(page.getByRole("region", { name: "Privacy report" })).toBeFocused();
  await expect(page.getByText("Inferable", { exact: true })).toBeVisible();
  await page.locator(".flow").scrollIntoViewIfNeeded();
  await expect(page.locator(".flow")).toHaveAttribute("data-renderer", "three");
  await expect(page).toHaveTitle(/Transaction Privacy Simulator/);
  await page.getByLabel("Amount (optional)").fill("8.5");
  await button(page, "Privacy center").click();
  await button(page, "Back to simulator").click();
  await expect(page.getByLabel("Amount (optional)")).toHaveValue("8.5");
  await page.goBack();
  await expect(input(page)).toHaveValue("");
  await expect(button(page, "Open simulator")).toBeVisible();
  await expect(page.locator("#inspect-title")).toBeInViewport();
  await expect(page.locator("body")).not.toContainText(unified);
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain(unified);
  await button(page, "Open simulator").click();
  await expect(page.getByLabel("Amount (optional)")).toHaveValue("8.5");
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  expect(outgoing).toEqual([]);
  expect(issues).toEqual([]);
});

test("mobile inspector returns to the edited preset and clears unfinished input on exit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/simulator/#shielded-example");
  await button(page, "Switch to light theme").click();
  const amount = page.getByLabel("Amount (optional)");
  await amount.fill("7.204");
  await button(page, "Open menu").click();
  await button(page, "Address inspector").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("#inspect-title")).toBeInViewport();
  await button(page, "Open menu").click();
  await button(page, "What we check").click();
  await expect(page.locator("#scope")).toBeFocused();
  await button(page, "Back to top").click();
  await expect(page.locator("#inspect-title")).toBeInViewport();
  await input(page).fill("unsubmitted");
  await page.goBack();
  await expect(button(page, "Open menu")).toBeFocused();
  await expect(amount).toHaveValue("7.204");
  await page.goForward();
  await expect(input(page)).toHaveValue("");
  await button(page, "Try an example").click();
  await chooseSender(page, "Transparent");
  await button(page, "Simulate shielded payment").click();
  await expect(page.getByRole("region", { name: "Privacy report" })).toBeFocused();
  await expect(amount).toHaveValue("7.204");
  await expect(page.getByText("Inferable", { exact: true })).toBeVisible();
});

test("inspector shows its fallback art and a failed local check cannot leave sample options", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "Worker", { value: undefined });
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = new Proxy(original, {
      apply(target, self, args) {
        return args[0] === "webgl2" ? null : Reflect.apply(target, self, args);
      },
    });
  });
  await page.goto("/inspector/");
  await expect(page.locator(".scan-art")).toBeVisible();
  await input(page).fill(unified);
  await button(page, "Inspect address").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("couldn’t run");
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(input(page)).toHaveValue(unified);
  await button(page, "Clear").click();
  await expect(input(page)).toHaveValue("");
  await expect(page.locator("#comparison").getByText("Example", { exact: true })).toBeVisible();
});
