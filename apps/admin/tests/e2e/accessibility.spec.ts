// M11 accessibility pass (ARCHITECTURE §7.5, WCAG 2.2 AA): 320 px reflow (1.4.10), 200 % zoom
// (1.4.4: a 1280 × 800 window at 200 % lays out as 640 × 400 CSS pixels) and a keyboard-only
// journey. The VoiceOver smoke test is manual (docs/OPERATIONS.md).
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  gotoReady,
  viewportWidth,
} from "./helpers";

test.describe.configure({ timeout: 120_000 });

const PAGES = [
  "/",
  "/inventory",
  "/inventory/new",
  "/inventory/purchases/new",
  "/recipes",
  "/recipes/new",
  "/calculator",
  "/calculator/saved",
  "/baking",
  "/baking/new",
  "/reports",
  "/reports/session-costs",
  "/reports/price-history",
  "/settings",
];

async function expectEveryPageReflows(page: Page) {
  for (const path of PAGES) {
    await gotoReady(page, path);
    await expectNoHorizontalOverflow(page);
    // The page's own navigation is still reachable (the menu button replaces the sidebar).
    await expect(page.getByRole("button", { name: /menu/i }).first(), path).toBeVisible();
  }
}

test("every page reflows at 320 px without sideways scrolling", async ({ page }, testInfo) => {
  test.skip(viewportWidth(page) !== 360, "run once, from the phone project");
  await page.setViewportSize({ width: 320, height: 640 });
  await expectEveryPageReflows(page);
  await gotoReady(page, "/baking/new");
  await expectNoAxeViolations(page, testInfo);
});

test("every page still works at 200 % zoom", async ({ page }) => {
  test.skip(viewportWidth(page) !== 1280, "run once, from the laptop project");
  await page.setViewportSize({ width: 640, height: 400 });
  await expectEveryPageReflows(page);
});

test("the sign-in page reflows at 320 px", async ({ browser }) => {
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    viewport: { width: 320, height: 640 },
  });
  const page = await context.newPage();
  await gotoReady(page, "/login");
  await expectNoHorizontalOverflow(page);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await context.close();
});

/** Presses Tab until `name`'s control has focus; fails if it never comes. */
async function tabTo(page: Page, matches: () => Promise<boolean>, what: string) {
  for (let i = 0; i < 60; i += 1) {
    if (await matches()) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab never reached ${what}`);
}

test("an ingredient can be added with the keyboard alone", async ({ page }) => {
  test.skip(![360, 1280].includes(viewportWidth(page)), "keyboard journey at 360 and 1280");
  const name = `Keyboard flour ${randomUUID().slice(0, 6)}`;
  await gotoReady(page, "/inventory/new");
  const field = page.getByRole("textbox", { name: "Name", exact: true });
  await tabTo(page, () => field.evaluate((el) => el === document.activeElement), "Name");
  await page.keyboard.type(name);
  const unit = page.getByRole("combobox", { name: "Base unit" });
  await tabTo(page, () => unit.evaluate((el) => el === document.activeElement), "Base unit");
  await expect(unit).toBeFocused();
  const submit = page.getByRole("button", { name: "Add ingredient" });
  await tabTo(page, () => submit.evaluate((el) => el === document.activeElement), "Add");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 15_000 });
});

test("every link and button on the dashboard is reachable with Tab", async ({ page }) => {
  test.skip(![360, 1280].includes(viewportWidth(page)), "keyboard walkthrough at 360 and 1280");
  await gotoReady(page, "/");
  const expected = await page
    .getByRole("main")
    .evaluate((main) =>
      [...main.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea")]
        .filter((el) => el.offsetParent !== null && !el.hasAttribute("disabled"))
        .map((el) => el.outerHTML),
    );
  const reached = new Set<string>();
  for (let i = 0; i < 200; i += 1) {
    await page.keyboard.press("Tab");
    const html = await page.evaluate(() => {
      const active = document.activeElement;
      return active && document.querySelector("main")?.contains(active) ? active.outerHTML : null;
    });
    if (html) reached.add(html);
    if (reached.size === expected.length) break;
  }
  expect(expected.filter((html) => !reached.has(html))).toEqual([]);
});
