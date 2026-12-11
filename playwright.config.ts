import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  use: {
    baseURL: "http://127.0.0.1:17342",
    channel: process.env.PLAYWRIGHT_CHANNEL,
    viewport: { width: 1080, height: 780 },
  },
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:17342",
    reuseExistingServer: !process.env.CI,
  },
});
