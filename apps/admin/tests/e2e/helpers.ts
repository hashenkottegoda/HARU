import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";

/** The page itself must never scroll sideways (ARCHITECTURE §7.4). */
export async function expectNoHorizontalOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, "page is wider than the viewport").toBeLessThanOrEqual(innerWidth);
}

/**
 * Runs axe with WCAG 2.x A/AA rules. Serious and critical violations fail the test;
 * minor/moderate ones are attached to the report so they stay visible.
 */
export async function expectNoAxeViolations(page: Page, testInfo: TestInfo) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();

  if (results.violations.length > 0) {
    await testInfo.attach("axe-violations.json", {
      body: JSON.stringify(results.violations, null, 2),
      contentType: "application/json",
    });
  }

  const blocking = results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map(
      (v) =>
        `${v.id} (${v.impact}): ${v.help} → ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    );
  expect(blocking, "serious/critical axe violations").toEqual([]);
}

export function viewportWidth(page: Page): number {
  const size = page.viewportSize();
  if (!size) throw new Error("tests always run with a fixed viewport");
  return size.width;
}

export function isPhone(page: Page) {
  return viewportWidth(page) < 768;
}

/**
 * Navigates and waits until the page's h1 is visible. React reveals streamed Suspense
 * boundaries shortly after load, so keyboard tests must not start before that.
 */
export async function gotoReady(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

/**
 * Waits until React has hydrated the element (attached its props). Typing or clicking before
 * then can be lost or trigger a native form submit.
 */
export async function waitForHydration(locator: Locator) {
  await expect
    .poll(() =>
      locator.evaluate((element) =>
        Object.keys(element).some((key) => key.startsWith("__reactProps")),
      ),
    )
    .toBe(true);
}
