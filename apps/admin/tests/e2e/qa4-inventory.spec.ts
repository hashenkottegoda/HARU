// QA (M3/M4) independent e2e checks: very long unbroken names on every inventory page at all
// four widths (overflow + axe), including the pack-size edit and purchase reversal pages that the
// other inventory spec doesn't visit, and the reverse-purchase journey at 360 and 1280.
import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  gotoReady,
  isPhone,
  viewportWidth,
  waitForHydration,
} from "./helpers";

test.describe.configure({ timeout: 120_000 });
const AFTER_SAVE = { timeout: 15_000 };

async function fill(field: Locator, value: string) {
  await waitForHydration(field);
  await field.fill(value);
  await expect(field).toHaveValue(value);
}

const stat = (page: Page, label: string) =>
  page
    .locator("dl > div")
    .filter({ visible: true })
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator("dd");

/** A 100-character name with no spaces (the longest allowed), unique per test run. */
function longName(): string {
  const base = `Qa4Unbroken${randomUUID().replace(/-/g, "")}`;
  return base.padEnd(100, "x");
}

async function addIngredient(page: Page, name: string): Promise<string> {
  await gotoReady(page, "/inventory/new");
  await fill(page.getByRole("textbox", { name: "Name", exact: true }), name);
  await page.getByRole("button", { name: "Add ingredient" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible(AFTER_SAVE);
  return new URL(page.url()).pathname;
}

async function addPackSize(page: Page, size: string, price: string, label: string) {
  const form = page.getByRole("form", { name: "Add a pack size" });
  await fill(form.getByRole("textbox", { name: "Pack size", exact: true }), size);
  await fill(form.getByRole("textbox", { name: /Latest price per pack/ }), price);
  await fill(form.getByRole("textbox", { name: /^Label/ }), label);
  await form.getByRole("button", { name: "Add pack size" }).click();
  await expect(form.getByRole("status")).toHaveText("Pack size added.", AFTER_SAVE);
}

async function recordSavedPackPurchase(page: Page, ingredientId: string, packs: string) {
  await gotoReady(page, `/inventory/purchases/new?ingredient=${ingredientId}`);
  await fill(page.getByRole("textbox", { name: "Number of packs" }), packs);
  await page.getByRole("button", { name: "Save purchase" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Purchase recorded." })).toBeVisible(
    AFTER_SAVE,
  );
}

async function check(page: Page, testInfo: Parameters<typeof expectNoAxeViolations>[1]) {
  await expect(page).toHaveTitle(/· HARU Admin$/);
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
}

/**
 * Like expectNoHorizontalOverflow, but soft (so every page is checked) and naming the widest
 * visible elements that stick out past the viewport, to make the defect report actionable.
 */
async function softOverflow(page: Page, target: string) {
  const result = await page.evaluate(() => {
    const width = window.innerWidth;
    const offenders = [...document.querySelectorAll("main *")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.right > width + 1 && el.checkVisibility();
      })
      .map((el) => {
        const r = el.getBoundingClientRect();
        const text = (el.textContent ?? "").trim().slice(0, 30);
        return `${el.tagName.toLowerCase()}[${Math.round(r.right)}px] "${text}"`;
      });
    return { scrollWidth: document.documentElement.scrollWidth, width, offenders };
  });
  expect
    .soft(result.scrollWidth, `${target} overflows: ${result.offenders.slice(-4).join(" | ")}`)
    .toBeLessThanOrEqual(result.width);
}

test("qa4: a 100-character unbroken name fits every inventory page at every width", async ({
  page,
}, testInfo) => {
  const name = longName();
  const label = `Lbl${randomUUID().replace(/-/g, "")}`.padEnd(60, "y");
  const path = await addIngredient(page, name);
  const ingredientId = path.split("/").at(-1) ?? "";
  await addPackSize(page, "500", "1000", label);
  await recordSavedPackPurchase(page, ingredientId, "2");
  await softOverflow(page, path);
  await expectNoAxeViolations(page, testInfo);

  const editOption = page
    .getByRole("list", { name: "Saved pack sizes" })
    .locator('a[href*="/options/"]')
    .first();
  const optionHref = await editOption.getAttribute("href");
  const reverse = page
    .getByRole("link", { name: /^Reverse the purchase of/ })
    .filter({ visible: true })
    .first();
  const reverseHref = await reverse.getAttribute("href");
  expect(optionHref).toMatch(/\/options\/[0-9a-f-]+\/edit$/);
  expect(reverseHref).toMatch(/\/inventory\/purchases\/[0-9a-f-]+\/reverse$/);

  for (const target of [
    `/inventory?q=${encodeURIComponent(name)}`,
    `${path}/edit`,
    `${path}/stock`,
    `/inventory/purchases/new?ingredient=${ingredientId}`,
    optionHref ?? "",
    reverseHref ?? "",
  ]) {
    await gotoReady(page, target);
    await expect(page).toHaveTitle(/· HARU Admin$/);
    await softOverflow(page, target);
    await expectNoAxeViolations(page, testInfo);
  }
});

test("qa4: reverse a purchase, then the history shows it reversed and stock is back", async ({
  page,
}, testInfo) => {
  test.skip(![360, 1280].includes(viewportWidth(page)), "journey runs at 360 and 1280");
  const name = `Qa4 Raisins ${randomUUID().slice(0, 6)}`;
  const path = await addIngredient(page, name);
  const ingredientId = path.split("/").at(-1) ?? "";
  await addPackSize(page, "250", "500", "Bag");
  await recordSavedPackPurchase(page, ingredientId, "3");
  await expect(stat(page, "In stock")).toHaveText("750.0 g");
  // 3 × 500 / 750 g = Rs. 2.00 / g = Rs. 2,000.00 / kg
  await expect(stat(page, "Average cost")).toHaveText("Rs. 2,000.00 / kg");

  await page
    .getByRole("link", { name: /^Reverse the purchase of/ })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Reverse purchase" })).toBeVisible();
  // Reason is required (client and server).
  const submit = page.getByRole("button", { name: "Reverse purchase" });
  await waitForHydration(submit);
  await submit.click();
  await expect(page.getByRole("textbox", { name: "Reason" })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await check(page, testInfo);
  await fill(page.getByRole("textbox", { name: "Reason" }), "Bought by mistake");
  await submit.click();
  await expect(page.getByRole("status").filter({ hasText: "Purchase reversed." })).toBeVisible(
    AFTER_SAVE,
  );
  await expect(stat(page, "In stock")).toHaveText("0.0 g");
  const history = isPhone(page)
    ? page.getByRole("list", { name: "Purchase history" })
    : page.getByRole("table", { name: "Purchase history" });
  await expect(history).toContainText("Reversed");
  const ledger = isPhone(page)
    ? page.getByRole("list", { name: "Stock ledger" })
    : page.getByRole("table", { name: "Stock ledger" });
  await expect(ledger).toContainText("Reversal");
  await expect(ledger).toContainText("Bought by mistake");
  await check(page, testInfo);
});

test("qa4: archived ingredients can't take purchases or stock changes from the UI", async ({
  page,
}) => {
  test.skip(viewportWidth(page) !== 768, "one width is enough for the rule");
  const name = `Qa4 Archived ${randomUUID().slice(0, 6)}`;
  const path = await addIngredient(page, name);
  const ingredientId = path.split("/").at(-1) ?? "";
  const archive = page.getByRole("button", { name: `Archive ${name}`, exact: true });
  await waitForHydration(archive);
  await archive.click();
  await expect(page.getByRole("button", { name: `Restore ${name}`, exact: true })).toBeVisible(
    AFTER_SAVE,
  );

  await gotoReady(page, `${path}/stock`);
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await gotoReady(page, `/inventory/purchases/new?ingredient=${ingredientId}`);
  const options = page
    .getByRole("combobox", { name: "Ingredient", exact: true })
    .getByRole("option", { name, exact: true });
  await expect(options).toHaveCount(0);
});
