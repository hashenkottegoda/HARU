import { expect, test } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow } from "./helpers";

const PAGES = [
  { path: "/", title: "Dashboard · HARU Admin", heading: "Dashboard" },
  { path: "/inventory", title: "Inventory · HARU Admin", heading: "Inventory" },
  { path: "/recipes", title: "Recipes · HARU Admin", heading: "Recipes" },
  { path: "/calculator", title: "Calculator · HARU Admin", heading: "Calculator" },
  { path: "/baking", title: "Baking · HARU Admin", heading: "Baking" },
  { path: "/reports", title: "Reports · HARU Admin", heading: "Reports" },
  { path: "/settings", title: "Settings · HARU Admin", heading: "Settings" },
];

for (const { path, title, heading } of PAGES) {
  test(`${path} renders with no overflow or axe violations`, async ({ page }, testInfo) => {
    await page.goto(path);
    await expect(page).toHaveTitle(title);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByRole("main")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page, testInfo);
  });
}

test("unknown URLs show the branded 404 page", async ({ page }, testInfo) => {
  const response = await page.goto("/this-page-does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page).toHaveTitle("Page not found · HARU Admin");
  await expect(page.getByRole("img", { name: "HARU Cookies" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to the dashboard" })).toHaveAttribute(
    "href",
    "/",
  );
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
});

test("pages are not indexed by search engines", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});
