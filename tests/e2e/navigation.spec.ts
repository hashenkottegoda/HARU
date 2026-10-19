import { expect, test } from "@playwright/test";
import { gotoReady, isPhone, viewportWidth } from "./helpers";

test("skip link moves focus to the main content", async ({ page }) => {
  await gotoReady(page, "/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});

test("the right navigation is shown for the viewport", async ({ page }) => {
  await gotoReady(page, "/");
  const width = viewportWidth(page);
  const quickActions = page.getByRole("navigation", { name: "Quick actions" });
  const visibleMainNav = page.getByRole("navigation", { name: "Main" });

  if (width < 768) {
    await expect(quickActions).toBeVisible();
    await expect(visibleMainNav).toHaveCount(0); // only inside the closed drawer
    await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible();
  } else if (width < 1024) {
    await expect(quickActions).toBeHidden();
    await expect(visibleMainNav).toHaveCount(1);
    await expect(visibleMainNav.getByRole("link", { name: "Inventory" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Expand menu" })).toBeVisible();
  } else {
    await expect(quickActions).toBeHidden();
    await expect(visibleMainNav).toHaveCount(1);
    await expect(visibleMainNav.getByText("Inventory")).toBeVisible();
  }
});

test("navigation links mark the current page", async ({ page }) => {
  test.skip(isPhone(page), "phones use the drawer (covered below)");
  await gotoReady(page, "/recipes");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Recipes" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Baking" }).click();
  await expect(page).toHaveURL("/baking");
  await expect(nav.getByRole("link", { name: "Baking" })).toHaveAttribute("aria-current", "page");
});

test("navigation works with the keyboard only", async ({ page }) => {
  test.skip(viewportWidth(page) < 1024, "sidebar is shown from 1024 px");
  await gotoReady(page, "/");
  const target = page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Calculator" });
  for (let i = 0; i < 15 && !(await target.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/calculator");
  await expect(page.getByRole("heading", { level: 1, name: "Calculator" })).toBeVisible();
});

test("the drawer traps focus, closes on Escape and navigates", async ({ page }) => {
  test.skip(viewportWidth(page) >= 1024, "the drawer is used below 1024 px");
  await gotoReady(page, "/");
  const triggerName = isPhone(page) ? "Open menu" : "Expand menu";
  const trigger = page.getByRole("button", { name: triggerName });

  await trigger.click();
  const drawer = page.getByRole("dialog", { name: "HARU Cookies" });
  await expect(drawer).toBeVisible();

  // Focus stays inside the drawer however far we tab.
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    expect(await drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }

  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await drawer.getByRole("link", { name: "Reports" }).click();
  await expect(page).toHaveURL("/reports");
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
});

test("phone quick actions reach their sections in one tap", async ({ page }) => {
  test.skip(!isPhone(page), "quick-action bar is phone-only");
  await gotoReady(page, "/");
  const bar = page.getByRole("navigation", { name: "Quick actions" });
  // "Record bake" opens a new session (M9); it was the session list until then.
  await bar.getByRole("link", { name: "Record bake" }).click();
  await expect(page).toHaveURL("/baking/new");
  // "Add stock" opens the purchase form (M4); it was the inventory list until then.
  await bar.getByRole("link", { name: "Add stock" }).click();
  await expect(page).toHaveURL("/inventory/purchases/new");
  await bar.getByRole("link", { name: "Calculate" }).click();
  await expect(page).toHaveURL("/calculator");
});

test("interactive controls are at least 44 px", async ({ page }) => {
  await gotoReady(page, "/");
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("a[href], button")]
      .filter((el) => el.offsetParent !== null && !el.classList.contains("sr-only"))
      .map((el) => ({
        el: el.getAttribute("aria-label") ?? el.textContent?.trim(),
        r: el.getBoundingClientRect(),
      }))
      .filter(({ r }) => r.width < 44 || r.height < 44)
      .map(({ el, r }) => `${el} ${Math.round(r.width)}×${Math.round(r.height)}`),
  );
  expect(small).toEqual([]);
});
