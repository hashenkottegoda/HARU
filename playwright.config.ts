import "dotenv/config";
import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { assertTestDatabaseUrl } from "./tests/helpers/test-database";
import { ADMIN_STATE } from "./tests/e2e/fixtures/paths";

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
  // One production server serves every browser, and sign-ins hash passwords on its main thread.
  // At the default (half the cores, 4 here) requests queued for 10 s+ and tests timed out at
  // random; 2 workers ran the whole suite green and faster (D-36).
  workers: 2,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    // Seeds an admin in haru_test and saves a signed-in browser state (tests/e2e/auth.setup.ts).
    { name: "setup", testMatch: /auth\.setup\.ts$/ },
    ...Object.entries(VIEWPORTS).map(([name, viewport]) => ({
      name,
      dependencies: ["setup"],
      use: {
        ...devices["Desktop Chrome"],
        viewport,
        hasTouch: viewport.width < 768,
        storageState: ADMIN_STATE,
      },
    })),
  ],
  // Tests run against a production build, so dev-only overlays don't affect axe or layout.
  // The app under test uses the guarded haru_test database (never the dev DB) and a secret
  // generated for this run, so no real secret is needed or committed.
  webServer: {
    command: `pnpm build && pnpm start --port ${PORT}`,
    url: `${baseURL}/login`,
    env: {
      DATABASE_URL: assertTestDatabaseUrl(process.env.DATABASE_URL_TEST),
      BETTER_AUTH_SECRET: randomBytes(32).toString("base64"),
      BETTER_AUTH_URL: baseURL,
      // Uploaded images go to a throwaway folder, never the dev storage (D-43).
      IMAGE_STORAGE_DIR: "storage/e2e-cookie-images",
    },
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
