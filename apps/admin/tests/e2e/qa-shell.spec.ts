// QA: independent checks of the M0 foundation and the M1 responsive shell against
// ARCHITECTURE §7.1 (logo), §7.4 (layout/breakpoints), §7.5 (a11y) and CLAUDE.md UI rules.
import { expect, test, type Page } from "@playwright/test";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  gotoReady,
  isPhone,
  viewportWidth,
} from "./helpers";

const PATHS = ["/", "/inventory", "/recipes", "/calculator", "/baking", "/reports", "/settings"];
const LONG_WORD = "Supercalifragilisticexpialidocious".repeat(8); // 272 chars, no break points

async function openDrawer(page: Page) {
  const trigger = page.getByRole("button", { name: isPhone(page) ? "Open menu" : "Expand menu" });
  await trigger.click();
  const drawer = page.getByRole("dialog", { name: "HARU Cookies" });
  await expect(drawer).toBeVisible();
  // Let the slide-in animation finish before measuring.
  await page.waitForFunction(
    () => document.querySelector('[data-slot="sheet-content"]')?.getAnimations().length === 0,
  );
  return { trigger, drawer };
}

test.describe("overflow beyond the four test widths", () => {
  test.skip(({ viewport }) => viewport?.width !== 1280, "sets its own viewport sizes; run once");

  // 320 = WCAG 1.4.10 reflow width; 640 ≈ 1280 at 200 % zoom; the rest are breakpoint edges.
  for (const width of [320, 640, 767, 1023, 1024, 1535]) {
    test(`no page overflows at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      for (const path of [...PATHS, "/this-page-does-not-exist"]) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectNoHorizontalOverflow(page);
      }
    });
  }
});

// Long names (ingredients, cookie types) will flow into these shared components (§7.4 "long
// names wrap instead of overflowing"). Replace the text of the real elements, one at a time.
for (const [label, selector] of [
  ["PageHeader title", "main h1"],
  ["PageHeader description", "main h1 + p"],
  ["EmptyState title", "main h2"],
  ["EmptyState description", "main h2 + div"],
  ["phone top bar title", "header p"],
] as const) {
  test(`long unbroken text in the ${label} wraps instead of overflowing`, async ({ page }) => {
    await gotoReady(page, "/inventory");
    const target = page.locator(selector).first();
    test.skip((await target.count()) === 0 || !(await target.isVisible()), `${label} not shown`);
    await target.evaluate((el, word) => (el.textContent = word), LONG_WORD);
    await expectNoHorizontalOverflow(page);
  });
}

test("the logo is never stretched, cropped or filtered", async ({ page }) => {
  for (const path of ["/", "/this-page-does-not-exist"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.evaluate(() =>
      Promise.all(
        [...document.images].map((img) =>
          img.complete ? null : new Promise((resolve) => img.addEventListener("load", resolve)),
        ),
      ),
    );
    const logos = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLImageElement>("img")]
        .filter((img) => img.offsetParent !== null)
        .map((img) => {
          const style = getComputedStyle(img);
          const r = img.getBoundingClientRect();
          return {
            src: img.currentSrc,
            width: r.width,
            height: r.height,
            natural: img.naturalWidth / img.naturalHeight,
            objectFit: style.objectFit,
            filter: style.filter,
            mixBlend: style.mixBlendMode,
          };
        }),
    );
    expect(logos.length, `${path} shows at least one logo`).toBeGreaterThan(0);
    for (const logo of logos) {
      // The badge, the stacked logo or the cookie mark (ARCH §7.1, D-56, D-57).
      expect(decodeURIComponent(logo.src)).toMatch(
        /\/brand\/(logo-512|logo-full-480|mark-256)\.png/,
      );
      // The box keeps the source's own proportions (square for the badge and mark, portrait for
      // the stacked logo): never stretched.
      expect(
        Math.abs(logo.width / logo.height - logo.natural),
        `${path} box matches the source's aspect ratio`,
      ).toBeLessThan(0.02);
      expect(logo.objectFit).toBe("contain");
      expect(logo.filter).toBe("none");
      expect(logo.mixBlend).toBe("normal");
    }
  }
});

test("every keyboard focus stop shows a visible focus indicator", async ({ page }) => {
  await gotoReady(page, "/");
  const seen = new Set<string>();
  const missing: string[] = [];
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      const outline = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2;
      const ring = s.boxShadow !== "none";
      return {
        key: `${el.tagName} ${el.getAttribute("aria-label") ?? el.textContent?.trim()}`,
        visible: outline || ring,
      };
    });
    if (!info || seen.has(info.key)) continue;
    seen.add(info.key);
    if (!info.visible) missing.push(info.key);
  }
  expect(seen.size).toBeGreaterThan(2);
  expect(missing, "focused elements without outline or ring").toEqual([]);
});

test("the tablet icon rail works with the keyboard and shows tooltips on focus", async ({
  page,
}) => {
  const width = viewportWidth(page);
  test.skip(width < 768 || width >= 1024, "the icon rail is shown from 768 to 1023 px");
  await gotoReady(page, "/");
  const rail = page.getByRole("navigation", { name: "Main" });
  const inventory = rail.getByRole("link", { name: "Inventory" });
  for (
    let i = 0;
    i < 15 && !(await inventory.evaluate((el) => el === document.activeElement));
    i++
  ) {
    await page.keyboard.press("Tab");
  }
  await expect(inventory).toBeFocused();
  await expect(page.getByRole("tooltip", { name: "Inventory" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/inventory");
  await expect(page.getByRole("heading", { level: 1, name: "Inventory" })).toBeVisible();
});

test("the drawer opens and closes with the keyboard only", async ({ page }) => {
  test.skip(viewportWidth(page) >= 1024, "the drawer is used below 1024 px");
  await gotoReady(page, "/");
  const trigger = page.getByRole("button", { name: isPhone(page) ? "Open menu" : "Expand menu" });
  for (let i = 0; i < 10 && !(await trigger.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press("Tab");
  }
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Enter");
  const drawer = page.getByRole("dialog", { name: "HARU Cookies" });
  await expect(drawer).toBeVisible();
  expect(await drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true);

  // Shift+Tab from the first stop wraps inside the drawer too.
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press("Shift+Tab");
    expect(await drawer.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }

  // Keyboard navigation from inside the drawer.
  const settings = drawer.getByRole("link", { name: "Settings" });
  for (
    let i = 0;
    i < 12 && !(await settings.evaluate((el) => el === document.activeElement));
    i++
  ) {
    await page.keyboard.press("Tab");
  }
  await expect(settings).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/settings");
  await expect(drawer).toBeHidden();
});

test("the open drawer has no overflow, no axe violations and 44 px targets", async ({
  page,
}, testInfo) => {
  test.skip(viewportWidth(page) >= 1024, "the drawer is used below 1024 px");
  await gotoReady(page, "/");
  const { drawer } = await openDrawer(page);
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
  const small = await drawer.evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>("a[href], button")]
      .map((el) => ({
        name: el.getAttribute("aria-label") ?? el.textContent?.trim(),
        r: el.getBoundingClientRect(),
      }))
      .filter(({ r }) => r.width < 44 || r.height < 44)
      .map(({ name, r }) => `${name} ${Math.round(r.width)}×${Math.round(r.height)}`),
  );
  expect(small).toEqual([]);
});

test("the drawer respects prefers-reduced-motion", async ({ page }) => {
  test.skip(viewportWidth(page) >= 1024, "the drawer is used below 1024 px");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await gotoReady(page, "/");
  await page.getByRole("button", { name: isPhone(page) ? "Open menu" : "Expand menu" }).click();
  const duration = await page
    .locator('[data-slot="sheet-content"]')
    .evaluate((el) => parseFloat(getComputedStyle(el).animationDuration) * 1000);
  expect(duration).toBeLessThanOrEqual(0.01);
});

test("the 404 page meets the 44 px target size", async ({ page }) => {
  await page.goto("/this-page-does-not-exist");
  const box = await page.getByRole("link", { name: "Back to the dashboard" }).boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
});

test("the phone quick-action bar never covers the end of the page content", async ({ page }) => {
  test.skip(!isPhone(page), "quick-action bar is phone-only");
  await gotoReady(page, "/");
  await page.evaluate(() => {
    const main = document.querySelector("main");
    const filler = document.createElement("div");
    filler.style.height = "2000px";
    const last = document.createElement("p");
    last.id = "qa-last";
    last.textContent = "Last line of content";
    main?.append(filler, last);
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  const lastBox = await page.locator("#qa-last").boundingBox();
  const barBox = await page.getByRole("navigation", { name: "Quick actions" }).boundingBox();
  if (!lastBox || !barBox) throw new Error("both boxes must exist");
  expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(barBox.y);
});

test("the phone top bar names the brand for screen readers", async ({ page }) => {
  // CLAUDE.md: the logo uses alt="HARU Cookies", or `decorative` only "when the name is printed
  // next to it". The phone top bar prints the section title, not "HARU Cookies".
  test.skip(!isPhone(page), "the top bar is phone-only");
  await gotoReady(page, "/inventory");
  const header = page.getByRole("banner");
  await expect(header).toBeVisible();
  const named =
    (await header.getByRole("img", { name: "HARU Cookies" }).count()) +
    (await header.getByText("HARU Cookies", { exact: true }).count());
  expect(named, "logo alt or visible brand name in the top bar").toBeGreaterThan(0);
});
