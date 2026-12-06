// QA2: focus visibility of the shared form primitives (ARCH §7.5 "a visible focus ring
// (--ring)", D-19 "a full-opacity ring focus ring"; WCAG 2.2 AA 2.4.7 Focus Visible and
// 1.4.11 Non-text Contrast: a focus indicator needs >= 3:1 against the colours next to it).
//
// No page uses Input or a destructive Button yet (M1+ forms will), so the real components are
// called here and the classes they produce are placed inside the real app shell, which carries
// the real CSS. (react-dom/server cannot load in the Playwright runner, so the components are
// called as plain functions and the className is read from the element they return.)
import type { ReactElement } from "react";
import { expect, test, type Page } from "@playwright/test";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function classOf(element: unknown): string {
  const className = (element as ReactElement<{ className?: string }>).props.className;
  if (!className) throw new Error("component returned no className");
  return className;
}

const VALID = classOf(Input({ id: "qa2-valid" }));
const INVALID = classOf(Input({ id: "qa2-invalid", "aria-invalid": true }));
const PRIMARY = classOf(Button({ children: "Save" }));
const DESTRUCTIVE = classOf(Button({ variant: "destructive", children: "Delete" }));

const PROBES = `
  <div id="qa2-probes" class="flex flex-col gap-4 p-4">
    <label for="qa2-valid">Valid</label>
    <input id="qa2-valid" class="${VALID}" />
    <label for="qa2-invalid">Invalid</label>
    <input id="qa2-invalid" aria-invalid="true" class="${INVALID}" />
    <button id="qa2-primary" type="button" class="${PRIMARY}">Save</button>
    <button id="qa2-destructive" type="button" class="${DESTRUCTIVE}">Delete</button>
  </div>`;

type Look = {
  boxShadow: string;
  border: string;
  outline: string;
  focusVisible: boolean;
  /** Lowest contrast between any visible focus-indicator colour and the page background. */
  indicatorContrast: number | null;
};

/** Measures an element's appearance; if `focus`, focuses it in keyboard modality first. */
async function look(page: Page, id: string, focus: boolean): Promise<Look> {
  if (focus) {
    // A keyboard press first, so Chrome treats the programmatic focus as keyboard focus.
    await page.keyboard.press("Shift");
    await page.locator(`#${id}`).focus();
  } else {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  }
  // Transitions are 150 ms; wait for them so the end state is measured.
  await page.waitForTimeout(400);
  return page.evaluate((elementId) => {
    const el = document.getElementById(elementId);
    if (!el) throw new Error(`missing #${elementId}`);
    const s = getComputedStyle(el);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("no 2d context");
    const pageBg = getComputedStyle(document.body).backgroundColor;
    // Composite a CSS colour over the page background and return sRGB 0..255.
    const composite = (colour: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = pageBg;
      ctx.fillRect(0, 0, 1, 1);
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b];
    };
    const luminance = ([r, g, b]: number[]) =>
      [r, g, b]
        .map((c) => (c ?? 0) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((sum, c, i) => sum + c * ([0.2126, 0.7152, 0.0722][i] ?? 0), 0);
    const contrast = (a: number[], b: number[]) => {
      const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const bg = composite(pageBg);

    // Split a box-shadow list on top-level commas only.
    const shadows: string[] = [];
    let depth = 0;
    let current = "";
    for (const ch of s.boxShadow) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        shadows.push(current.trim());
        current = "";
      } else current += ch;
    }
    if (current.trim()) shadows.push(current.trim());

    const indicatorColours: string[] = [];
    for (const shadow of shadows) {
      if (shadow === "none") continue;
      const colour = shadow.match(/^(\w+\([^)]*\))/)?.[1];
      const lengths = shadow
        .replace(/^\w+\([^)]*\)/, "")
        .trim()
        .split(/\s+/)
        .map(parseFloat);
      const spread = lengths[3] ?? 0;
      if (colour && spread >= 1 && !/\/\s*0\)$|,\s*0\)$/.test(colour)) {
        indicatorColours.push(colour);
      }
    }
    if (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 1) {
      indicatorColours.push(s.outlineColor);
    }
    const ratios = indicatorColours.map((c) => contrast(composite(c), bg)).filter((r) => r > 1.01); // fully transparent shadows are not indicators
    return {
      boxShadow: s.boxShadow,
      border: `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`,
      // An outline with style "none" draws nothing, whatever its width and colour say.
      outline:
        s.outlineStyle === "none"
          ? "none"
          : `${s.outlineWidth} ${s.outlineStyle} ${s.outlineColor}`,
      focusVisible: el.matches(":focus-visible"),
      indicatorContrast: ratios.length ? Math.max(...ratios) : null,
    };
  }, id);
}

test.describe("focus states of shared form controls", () => {
  test.skip(({ viewport }) => viewport?.width !== 1280, "viewport-independent; run once");

  test.beforeEach(async ({ page }) => {
    await page.goto("/settings");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle"); // inject after hydration
    await page.evaluate((html) => {
      document.querySelector("main")?.insertAdjacentHTML("afterbegin", html);
    }, PROBES);
  });

  for (const [label, id] of [
    ["a valid input", "qa2-valid"],
    ["an invalid input (aria-invalid)", "qa2-invalid"],
    ["the primary button", "qa2-primary"],
    ["the destructive button", "qa2-destructive"],
  ] as const) {
    test(`${label} looks different when it has keyboard focus`, async ({ page }) => {
      const before = await look(page, id, false);
      const after = await look(page, id, true);
      expect(after.focusVisible, "element matches :focus-visible").toBe(true);
      expect(
        [after.boxShadow, after.border, after.outline],
        `focused and unfocused ${label} look identical (WCAG 2.4.7)`,
      ).not.toEqual([before.boxShadow, before.border, before.outline]);
    });

    test(`${label}: focus indicator has at least 3:1 contrast with the page`, async ({ page }) => {
      const after = await look(page, id, true);
      expect(after.indicatorContrast, `indicator found (${after.boxShadow})`).not.toBeNull();
      expect(
        after.indicatorContrast ?? 0,
        `focus ring ${after.boxShadow} vs page background (WCAG 1.4.11)`,
      ).toBeGreaterThanOrEqual(3);
    });
  }
});
