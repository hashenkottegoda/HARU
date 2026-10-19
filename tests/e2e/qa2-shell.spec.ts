// QA2: shell checks that earlier specs leave out or could skip without anyone noticing.
// Requirements: ARCH §7.4 (layout, "long names wrap instead of overflowing"), §7.5 (landmarks,
// skip link, focus trap, WCAG 2.2 AA), CLAUDE.md UI rules (44 px targets, no overflow at
// 360/768/1280/1920), IMPLEMENTATION_PLAN M1 shell criteria.
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  gotoReady,
  isPhone,
  viewportWidth,
} from "./helpers";

const PATHS = ["/", "/inventory", "/recipes", "/calculator", "/baking", "/reports", "/settings"];
const LONG_WORD = "Chocolatechipoatmealraisinmacadamia".repeat(8);

async function waitForDrawer(page: Page): Promise<Locator> {
  const drawer = page.getByRole("dialog", { name: "HARU Cookies" });
  await expect(drawer).toBeVisible();
  await page.waitForFunction(
    () => document.querySelector('[data-slot="sheet-content"]')?.getAnimations().length === 0,
  );
  return drawer;
}

// qa-shell.spec.ts skips its long-text checks when the target element is missing, so a broken
// selector or a removed element would pass silently. Here each element is expected to exist at
// the widths where it is shown, and the test fails if it doesn't.
test("long unbroken names wrap in every shared text slot (no silent skip)", async ({ page }) => {
  // An empty report (M10) has every slot: no session is ever confirmed on this far-off day. The
  // section placeholders this used to read are gone.
  await gotoReady(page, "/reports/session-costs?from=2099-06-30&to=2099-06-30");
  const main = page.getByRole("main");
  const slots: [string, Locator][] = [
    [
      "PageHeader title",
      main.getByRole("heading", { level: 1, name: "Total cost per baking session" }),
    ],
    ["PageHeader description", main.getByText(/^Sessions baked: /)],
    ["EmptyState title", main.getByRole("heading", { level: 2, name: "No confirmed sessions" })],
    ["EmptyState description", main.getByText("Sessions appear here once they are confirmed.")],
  ];
  if (isPhone(page)) {
    slots.push(["phone top bar title", page.getByRole("banner").getByText("Reports")]);
  }
  for (const [label, locator] of slots) {
    await expect(locator, `${label} is shown`).toBeVisible();
    await locator.evaluate((el, word) => (el.textContent = word), LONG_WORD);
    await expectNoHorizontalOverflow(page);
  }
});

test("each page has one main landmark, one h1 and a labelled navigation", async ({ page }) => {
  for (const path of PATHS) {
    await gotoReady(page, path);
    await expect(page.getByRole("main"), path).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 }), path).toHaveCount(1);
    if (isPhone(page)) {
      await expect(page.getByRole("banner"), path).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Quick actions" }), path).toBeVisible();
    } else {
      await expect(page.getByRole("navigation", { name: "Main" }), path).toHaveCount(1);
    }
  }
});

test("the drawer marks the current page and hides the page behind it", async ({ page }) => {
  test.skip(viewportWidth(page) >= 1024, "the drawer is used below 1024 px");
  await gotoReady(page, "/calculator");
  await page.getByRole("button", { name: isPhone(page) ? "Open menu" : "Expand menu" }).click();
  const drawer = await waitForDrawer(page);
  await expect(drawer.getByRole("link", { name: "Calculator" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(drawer.locator('[aria-current="page"]')).toHaveCount(1);
  // While the modal drawer is open, the rail and quick actions are hidden from assistive tech,
  // so only the drawer's navigation is exposed.
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(1);
  await expect(page.getByRole("navigation", { name: "Quick actions" })).toHaveCount(0);
  await expect(page.getByRole("main")).toHaveCount(0);
});

test("the skip link is the first tab stop and is a 44 px target when shown", async ({ page }) => {
  for (const path of ["/", "/settings"]) {
    await gotoReady(page, path);
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip, path).toBeFocused();
    const box = await skip.boundingBox();
    expect(box?.height ?? 0, path).toBeGreaterThanOrEqual(44);
    expect(box?.width ?? 0, path).toBeGreaterThanOrEqual(44);
  }
});

// WCAG 2.2 AA 1.4.12 Text Spacing: no loss of content when users raise line, letter, word and
// paragraph spacing. Checked as "no horizontal page overflow" with those overrides applied.
test("pages survive WCAG text-spacing overrides without overflowing", async ({ page }) => {
  for (const path of [...PATHS, "/this-page-does-not-exist"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.addStyleTag({
      content: `* { line-height: 1.5 !important; letter-spacing: 0.12em !important;
        word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }`,
    });
    await expectNoHorizontalOverflow(page);
  }
});

test("unknown URLs below a section also show the branded 404", async ({ page }, testInfo) => {
  for (const path of ["/inventory/does-not-exist", "/settings/x/y", "/baking/123/print"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(page, path).toHaveTitle("Page not found · HARU Admin");
    await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
    await expect(page.getByRole("img", { name: "HARU Cookies" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  await expectNoAxeViolations(page, testInfo);
});

test("the open drawer has no overflow at the 320 px reflow width", async ({ page }) => {
  test.skip(viewportWidth(page) !== 360, "phone-only; sets its own 320 px viewport");
  await page.setViewportSize({ width: 320, height: 640 });
  await gotoReady(page, "/");
  await page.getByRole("button", { name: "Open menu" }).click();
  const drawer = await waitForDrawer(page);
  await expectNoHorizontalOverflow(page);
  const box = await drawer.boundingBox();
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(320);
  // The close button stays reachable and is a 44 px target.
  const close = drawer.getByRole("button", { name: "Close" });
  const closeBox = await close.boundingBox();
  expect(closeBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(closeBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await close.click();
  await expect(drawer).toBeHidden();
});
