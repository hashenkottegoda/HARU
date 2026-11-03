import { defineConfig, devices } from "@playwright/test";

// The public site (web/, ARCH D-59): Playwright against the built static export, served the way
// nginx serves it (web/scripts/serve-out.mjs). Needs no database or admin. `pnpm test:site`.
const PORT = 4322;
const baseURL = `http://127.0.0.1:${PORT}`;

const VIEWPORTS = {
  "mobile-360": { width: 360, height: 780 },
  "tablet-768": { width: 768, height: 1024 },
  "laptop-1280": { width: 1280, height: 800 },
  "desktop-1920": { width: 1920, height: 1080 },
} as const;

export default defineConfig({
  testDir: "tests/e2e-site",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL, trace: "retain-on-failure" },
  projects: Object.entries(VIEWPORTS).map(([name, viewport]) => ({
    name,
    use: {
      ...devices["Desktop Chrome"],
      // Real Chrome in CI: the reel is H.264, which Playwright's Chromium can't play on Linux.
      channel: process.env.CI ? "chrome" : undefined,
      viewport,
      hasTouch: viewport.width < 768,
    },
  })),
  webServer: {
    command: `pnpm site:build && node web/scripts/serve-out.mjs ${PORT}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
