import "./load-env";
import { defineConfig, devices } from "@playwright/test";

// The public site against a production build (next build + next start), as it runs on the
// server. Pages that read the database use haru_test, never the dev database. `pnpm test:e2e:web`.
const PORT = 4322;
const baseURL = `http://127.0.0.1:${PORT}`;

const testDatabase = process.env.DATABASE_URL_TEST ?? "";
if (!/\/[a-z0-9_]+_test(\?|$)/.test(testDatabase)) {
  throw new Error("DATABASE_URL_TEST must name a database ending in _test (see .env.example).");
}

const VIEWPORTS = {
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
    command: `pnpm build && pnpm start --port ${PORT}`,
    url: baseURL,
    env: { DATABASE_URL: testDatabase },
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
