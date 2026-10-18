// M1 e2e: login → dashboard → logout, deep link while signed out → login → back to the deep
// link, the generic error, the rate limit message, and a forged cookie that gets past the
// proxy but not requireAdmin(). Plus overflow + axe for the login page at all four widths.
import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow, viewportWidth } from "./helpers";
import { newE2EAdmin, signInThroughForm, useOwnClientIp } from "./fixtures/admins";

test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(async ({ page }) => useOwnClientIp(page));

// Scoped to the form: Next's route announcer is also role="alert".
const formAlert = (page: Page) => page.locator("form").getByRole("alert");

// A successful sign-in does a full page load (scrypt check + render), slow under parallel runs.
const AFTER_SIGN_IN = { timeout: 15_000 };
// A refused sign-in is the same server round trip (password hashing included), so it gets the
// same allowance when the four viewport projects share one server (M3/M4 added e2e load).
const AFTER_SIGN_IN_ATTEMPT = AFTER_SIGN_IN;

async function signOutThroughMenu(page: Page) {
  if (viewportWidth(page) < 1024) {
    await page.getByRole("button", { name: /^(Open|Expand) menu$/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  }
  await page.getByRole("button", { name: "Sign out" }).click();
}

test("signed-out visits to admin pages go to the login page", async ({ page }) => {
  for (const path of [
    "/",
    "/inventory",
    "/recipes",
    "/calculator",
    "/baking",
    "/reports",
    "/settings",
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/login(\?next=.*)?$/);
    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  }
});

test("login → dashboard → logout", async ({ page }) => {
  const admin = await newE2EAdmin("Dilini Perera");
  await page.goto("/login");
  await signInThroughForm(page, admin.email);

  await expect(page).toHaveURL(/\/$/, AFTER_SIGN_IN);
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  if (viewportWidth(page) >= 1024) {
    await expect(page.getByRole("region", { name: "Account" })).toContainText("Dilini Perera");
  }

  await signOutThroughMenu(page);
  await expect(page).toHaveURL(/\/login$/);
  // The session is gone on the server, not just hidden: the dashboard sends us back.
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});

test("a deep link survives signing in", async ({ page }) => {
  const admin = await newE2EAdmin();
  await page.goto("/recipes?tab=versions");
  await expect(page).toHaveURL(/\/login\?next=%2Frecipes%3Ftab%3Dversions$/);
  await signInThroughForm(page, admin.email);
  await expect(page).toHaveURL(/\/recipes\?tab=versions$/, AFTER_SIGN_IN);
  await expect(page.getByRole("heading", { level: 1, name: "Recipes" })).toBeVisible();
});

test("an off-site next parameter is ignored", async ({ page }) => {
  const admin = await newE2EAdmin();
  await page.goto("/login?next=https://evil.example/");
  await signInThroughForm(page, admin.email);
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/, AFTER_SIGN_IN);
});

test("a wrong password shows a generic error and stays signed out", async ({ page }) => {
  const admin = await newE2EAdmin();
  await page.goto("/login");
  await signInThroughForm(page, admin.email, "definitely not it");
  await expect(formAlert(page)).toHaveText(
    "Email or password is incorrect.",
    AFTER_SIGN_IN_ATTEMPT,
  );
  await expect(page).toHaveURL(/\/login$/);

  // Same message for an email that has no account.
  await signInThroughForm(page, "nobody@haru.test", "definitely not it");
  await expect(formAlert(page)).toHaveText(
    "Email or password is incorrect.",
    AFTER_SIGN_IN_ATTEMPT,
  );
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
});

test("empty fields show errors linked to their inputs", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Sign in" }).click();
  const email = page.getByLabel("Email");
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(email).toHaveAccessibleDescription("Enter an email address");
  await expect(page.getByLabel("Password")).toHaveAccessibleDescription("Enter your password");
});

test("repeated failures are rate limited", async ({ page }) => {
  test.skip(viewportWidth(page) !== 1280, "one viewport is enough for a server-side limit");
  const admin = await newE2EAdmin();
  await page.goto("/login");
  for (let i = 0; i < 6; i++) {
    await signInThroughForm(page, admin.email, `wrong password ${i}`);
    await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled(AFTER_SIGN_IN_ATTEMPT);
  }
  await expect(formAlert(page)).toHaveText(
    "Too many sign-in attempts. Wait a few minutes and try again.",
  );
});

test("a forged session cookie passes the proxy but not the server check", async ({
  page,
  context,
  baseURL,
}) => {
  await context.addCookies([
    { name: "better-auth.session_token", value: "forged.value", url: baseURL ?? "" },
  ]);
  await page.goto("/inventory");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
});

test("the auth API exposes no sign-up or session endpoints", async ({ request }) => {
  const signUp = await request.post("/api/auth/sign-up/email", {
    data: { email: "new@haru.test", password: "a long enough password", name: "New" },
  });
  expect(signUp.status()).toBe(404);
  expect((await request.get("/api/auth/get-session")).status()).toBe(404);
  expect((await request.get("/api/auth/ok")).status()).toBe(404);
});

test("the login page has the logo, no overflow and no axe violations", async ({
  page,
}, testInfo) => {
  await page.goto("/login");
  await expect(page).toHaveTitle("Sign in · HARU Admin");
  await expect(page.getByRole("img", { name: "HARU Cookies" })).toBeVisible();
  await expect(page.getByRole("link", { name: /sign up|register/i })).toHaveCount(0);
  // A submit before hydration must never put the password in the URL (default method is GET).
  await expect(page.locator("form")).toHaveAttribute("method", "post");
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  // With the error showing too.
  await signInThroughForm(page, "nobody@haru.test", "definitely not it");
  await expect(formAlert(page)).toBeVisible(AFTER_SIGN_IN_ATTEMPT);
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
});

test.describe("signed in", () => {
  test("visiting /login goes straight to the dashboard", async ({ page }) => {
    const admin = await newE2EAdmin();
    await page.goto("/login");
    await signInThroughForm(page, admin.email);
    await expect(page).toHaveURL(/\/$/, AFTER_SIGN_IN);
    await page.goto("/login");
    await expect(page).toHaveURL(/\/$/);
  });
});
