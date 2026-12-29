import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4188";
export default defineConfig({
  testDir: "./tests",
  // Several concurrent software WebGL contexts can starve unrelated page interactions.
  workers: 2,
  timeout: 60000,
  expect: { timeout: 10000 },
  use: { baseURL, actionTimeout: 15000, trace: "off", screenshot: "off", video: "off" },
  webServer: {
    command: "node scripts/serve.mjs",
    cwd: "./apps/web",
    url: baseURL,
    env: { PORT: "4188" },
    reuseExistingServer: false,
  },
});
