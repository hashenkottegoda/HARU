// M11: the Content-Security-Policy and the other security headers (ARCHITECTURE §9, D-48), and
// proof that the app's pages run under that policy without the browser refusing anything.
import { expect, test, type Page } from "@playwright/test";
import { gotoReady } from "./helpers";

test.describe.configure({ timeout: 90_000 });
test.skip(({ viewport }) => viewport?.width !== 1280, "headers don't depend on the viewport");

const DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
];

/** Collects every message the browser logs when the policy blocks something. */
function watchViolations(page: Page): string[] {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text())) violations.push(message.text());
  });
  return violations;
}

test("every response carries the security headers and a strict policy", async ({ request }) => {
  for (const path of [
    "/",
    "/login",
    "/inventory",
    "/brand/logo-192.png",
    "/api/auth/get-session",
  ]) {
    const headers = (await request.get(path, { maxRedirects: 0 })).headers();
    const policy = headers["content-security-policy"] ?? "";
    for (const directive of DIRECTIVES)
      expect(policy, `${path}: ${directive}`).toContain(directive);
    // Production never allows eval (only `pnpm dev` does, for React's error overlay).
    expect(policy, path).not.toContain("unsafe-eval");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["x-frame-options"], path).toBe("DENY");
    expect(headers["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
    expect(headers["permissions-policy"], path).toContain("camera=()");
    expect(headers["cross-origin-opener-policy"], path).toBe("same-origin");
    expect(headers["x-powered-by"], path).toBeUndefined();
  }
});

test("the pages run under the policy without anything being refused", async ({ page }) => {
  const violations = watchViolations(page);
  for (const path of [
    "/",
    "/inventory",
    "/inventory/new",
    "/inventory/purchases/new",
    "/recipes",
    "/recipes/new",
    "/calculator",
    "/baking",
    "/baking/new",
    "/reports",
    "/reports/session-costs",
    "/settings",
  ]) {
    await gotoReady(page, path);
    // Client navigation and the interactive parts load their scripts after the first paint.
    await page.waitForLoadState("networkidle");
  }
  expect(violations).toEqual([]);
});

test("the sign-in page runs under the policy too", async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  const violations = watchViolations(page);
  await gotoReady(page, "/login");
  await page.waitForLoadState("networkidle");
  expect(violations).toEqual([]);
  await context.close();
});

test("a script injected from another origin is refused", async ({ page }) => {
  const violations = watchViolations(page);
  await gotoReady(page, "/");
  const loaded = await page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const script = document.createElement("script");
        script.src = "https://example.com/evil.js";
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.head.append(script);
      }),
  );
  expect(loaded).toBe(false);
  await expect.poll(() => violations.length).toBeGreaterThan(0);
});
