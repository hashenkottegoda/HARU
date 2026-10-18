import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const baseURL = `http://127.0.0.1:${PORT}`;

// The four test widths from ARCHITECTURE §7.4. Every core page is checked at all of them.
export const VIEWPORTS = {
  "mobile-360": { width: 360, height: 780 },
  "tablet-768": { width: 768, height: 1024 },
  "laptop-1280": { width: 1280, height: 800 },
  "desktop-1920": { width: 1920, height: 1080 },
} as const;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: Object.entries(VIEWPORTS).map(([name, viewport]) => ({
    name,
    use: {
      ...devices["Desktop Chrome"],
      viewport,
      hasTouch: viewport.width < 768,
    },
  })),
  // Tests run against a production build, so dev-only overlays don't affect axe or layout.
  webServer: {
    command: `pnpm build && pnpm start --port ${PORT}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
