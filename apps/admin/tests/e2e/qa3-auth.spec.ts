// QA3: M1 journeys and edge cases that the M1 specs leave out. Requirements: IMPLEMENTATION_PLAN
// M1 (keyboard-only shell, no overflow/axe on login/shell/404 at 4 widths, deep link survives
// sign-in), ARCH §7.5 (focus, labelled errors), §9 (no open redirect via next), CLAUDE.md UI rules.
// Every test that signs out uses its own admin, so the shared signed-in state is never revoked.
import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  viewportWidth,
  waitForHydration,
} from "./helpers";
import { insertAdmin, newE2EAdmin, signInThroughForm, useOwnClientIp } from "./fixtures/admins";
import { E2E_PASSWORD } from "./fixtures/admins";

const AFTER_SIGN_IN = { timeout: 15_000 };

async function tabUntil(page: Page, target: Locator, max = 60) {
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target, "reached with Tab").toBeFocused();
}

async function openDrawerIfNeeded(page: Page): Promise<Locator> {
  if (viewportWidth(page) >= 1024) return page.locator("body");
  await page.getByRole("button", { name: /^(Open|Expand) menu$/ }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toBeVisible();
  await page.waitForFunction(
    () => document.querySelector('[data-slot="sheet-content"]')?.getAnimations().length === 0,
  );
  return drawer;
}

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.beforeEach(async ({ page }) => useOwnClientIp(page));

  test("keyboard only: sign in, then sign out", async ({ page }) => {
    const admin = await newE2EAdmin("Keyboard Admin");
    await page.goto("/login");
    const email = page.getByLabel("Email");
    await waitForHydration(page.getByRole("button", { name: "Sign in" }));

    await tabUntil(page, email, 10);
    await page.keyboard.type(admin.email);
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Password")).toBeFocused();
    await page.keyboard.type(E2E_PASSWORD);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/, AFTER_SIGN_IN);
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();

    const signOut = page.getByRole("button", { name: "Sign out" });
    if (viewportWidth(page) < 1024) {
      const menu = page.getByRole("button", { name: /^(Open|Expand) menu$/ });
      await tabUntil(page, menu);
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog")).toBeVisible();
    } else {
      await expect(signOut).toBeVisible();
    }
    await tabUntil(page, signOut);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/login$/, AFTER_SIGN_IN);
    await page.goto("/settings");
    await expect(page).toHaveURL(/\/login\?next=%2Fsettings$/);
  });

  test("an empty submit focuses the first invalid field", async ({ page }) => {
    await page.goto("/login");
    const button = page.getByRole("button", { name: "Sign in" });
    await waitForHydration(button);
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByLabel("Email")).toBeFocused();
  });

  test("focus is not lost after a wrong password submitted from the button", async ({ page }) => {
    const admin = await newE2EAdmin();
    await page.goto("/login");
    const button = page.getByRole("button", { name: "Sign in" });
    await waitForHydration(button);
    await page.getByLabel("Email").fill(admin.email);
    await page.getByLabel("Password").fill("definitely not it");
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("form").getByRole("alert")).toHaveText(
      "Email or password is incorrect.",
    );
    await expect(button).toBeEnabled();
    // WCAG 2.4.3: after the failed attempt the keyboard user must still be inside the form,
    // not dumped on <body> because the focused button was disabled while pending.
    const active = await page.evaluate(() => document.activeElement?.tagName ?? "NONE");
    expect(active, "focused element after the error").not.toBe("BODY");
  });

  test("a deep link with several query parameters survives signing in", async ({ page }) => {
    const admin = await newE2EAdmin();
    const deepLink = "/calculator?cookies=12&weight=70&name=Choc%20chip%20%26%20oat";
    await page.goto(deepLink);
    await expect(page).toHaveURL(/\/login\?next=/);
    await signInThroughForm(page, admin.email);
    await expect(page).toHaveURL(/\/calculator\?/, AFTER_SIGN_IN);
    // "+" and "%20" are the same space in a query string; compare the decoded parameters.
    const landed = new URL(page.url());
    expect(landed.pathname).toBe("/calculator");
    expect([...landed.searchParams]).toEqual([
      ["cookies", "12"],
      ["weight", "70"],
      ["name", "Choc chip & oat"],
    ]);
    await expect(page.getByRole("heading", { level: 1, name: "Calculator" })).toBeVisible();
  });

  test("an unknown URL while signed out goes to the login page", async ({ page }) => {
    await page.goto("/no-such-page?x=1");
    await expect(page).toHaveURL(/\/login\?next=%2Fno-such-page%3Fx%3D1$/);
  });

  test("next cannot send the admin off-site (dot-segment trick)", async ({ page }) => {
    test.skip(viewportWidth(page) !== 1280, "server-side check; one viewport is enough");
    // Match on the host only: the login URL itself contains "evil.example" in its query.
    await page.route(
      (url) => url.hostname === "evil.example",
      (route) =>
        route.fulfill({ status: 200, contentType: "text/html", body: "<title>evil</title>evil" }),
    );
    const admin = await newE2EAdmin();
    await page.goto("/login?next=%2F.%2F%2Fevil.example%2F");
    await signInThroughForm(page, admin.email);
    await page.waitForLoadState("load");
    await page.waitForTimeout(1500);
    expect.soft(new URL(page.url()).host, "after the sign-in form").toBe("127.0.0.1:3100");

    // Already signed in: the login page redirects on the server.
    await page.goto("/login?next=%2F..%2F%2Fevil.example%2F");
    await page.waitForTimeout(500);
    expect.soft(new URL(page.url()).host, "server redirect when signed in").toBe("127.0.0.1:3100");
  });

  test("the back button after sign-out does not show the admin pages", async ({ page }) => {
    const admin = await newE2EAdmin("Back Button Admin");
    await page.goto("/login?next=%2Finventory");
    await signInThroughForm(page, admin.email);
    await expect(page.getByRole("heading", { level: 1, name: "Inventory" })).toBeVisible(
      AFTER_SIGN_IN,
    );
    // Client-side navigation fills the router cache, the way an admin actually moves around.
    const drawer = await openDrawerIfNeeded(page);
    await drawer.getByRole("link", { name: "Recipes" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Recipes" })).toBeVisible();

    const menu = await openDrawerIfNeeded(page);
    await menu.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/, AFTER_SIGN_IN);

    await page.goBack();
    await page.waitForLoadState("load");
    await page.waitForTimeout(1500);
    await expect(page.getByRole("heading", { level: 1, name: "Recipes" })).toBeHidden();
    // Visible content only: Next keeps the previous route's DOM hidden for back/forward.
    await expect(page.getByText("Back Button Admin").filter({ visible: true })).toHaveCount(0);
  });

  test("login page with field errors: no overflow, no axe violations", async ({
    page,
  }, testInfo) => {
    await page.goto(`/login?next=${encodeURIComponent(`/recipes?q=${"x".repeat(400)}`)}`);
    const button = page.getByRole("button", { name: "Sign in" });
    await waitForHydration(button);
    await page.getByLabel("Email").fill("not-an-email");
    await button.click();
    await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Email")).toHaveAccessibleDescription(
      "Enter a valid email address",
    );
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page, testInfo);
  });

  test("long admin names and emails wrap in the account menu", async ({ page }, testInfo) => {
    const name = "Wickramasinghearachchige".repeat(4).slice(0, 100);
    const email = `${randomUUID()}${"l".repeat(28)}@${"d".repeat(60)}.${"e".repeat(60)}.${"f".repeat(60)}.test`;
    await insertAdmin({ name, email });
    await page.goto("/login");
    await signInThroughForm(page, email);
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible(
      AFTER_SIGN_IN,
    );
    const scope = await openDrawerIfNeeded(page);
    const account = scope.getByRole("region", { name: "Account" });
    await expect(account).toContainText(name);
    await expect(account).toContainText(email);
    await expectNoHorizontalOverflow(page);
    const overflow = await account.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow, "account section scrolls sideways").toBeLessThanOrEqual(0);
    const box = await account.boundingBox();
    expect(box && box.x + box.width).toBeLessThanOrEqual(viewportWidth(page));
    await expectNoAxeViolations(page, testInfo);
  });
});

test.describe("signed in (shared state; never signs out)", () => {
  test("the shell with the account menu open has no overflow or axe violations", async ({
    page,
  }, testInfo) => {
    await page.goto("/settings");
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    const scope = await openDrawerIfNeeded(page);
    const account = scope.getByRole("region", { name: "Account" });
    await expect(account).toContainText("E2E Admin");
    const signOut = account.getByRole("button", { name: "Sign out" });
    const box = await signOut.boundingBox();
    expect(box?.height ?? 0, "Sign out touch target").toBeGreaterThanOrEqual(44);
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page, testInfo);
  });

  test("the 404 page has no overflow or axe violations when signed in", async ({
    page,
  }, testInfo) => {
    const response = await page.goto("/inventory/does-not-exist?x=1");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page, testInfo);
  });

  test("oven rate form rejects out-of-range and malformed values", async ({ page }) => {
    await page.goto("/settings");
    const field = page.getByLabel("Oven rate (Rs. per hour)");
    const save = page.getByRole("button", { name: "Save oven rate" });
    await waitForHydration(field);
    const cases: [string, RegExp][] = [
      ["100000.01", /at most Rs\. 100,000/],
      ["1e5", /at most 2 decimal places/],
      ["0.001", /at most 2 decimal places/],
      ["-1", /at most 2 decimal places/],
      ["   ", /Enter the oven rate/],
    ];
    for (const [value, message] of cases) {
      await field.fill(value);
      await save.click();
      await expect(field, value).toHaveAttribute("aria-invalid", "true");
      await expect(field, value).toHaveAccessibleDescription(message);
    }
    await expect(page.getByRole("status")).toHaveText("");
  });
});
