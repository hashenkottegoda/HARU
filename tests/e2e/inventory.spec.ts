// M3 + M4 journeys (ARCHITECTURE §8.4): ingredients with pack sizes, opening stock, a purchase
// with a confirmed price change, waste, the stock ledger, and responsive/axe checks.
import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createTestPrisma } from "../helpers/db";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  gotoReady,
  isPhone,
  viewportWidth,
  waitForHydration,
} from "./helpers";

// Every test here is a multi-page journey (several saves, reloads and axe passes). With four
// viewport projects in parallel on one machine they can take longer than the default 30 s.
test.describe.configure({ timeout: 90_000 });

// After a save the server action, the revalidated page and any navigation share one server with
// three other browsers, so results can take longer than the default 5 s (as in auth.spec.ts).
const AFTER_SAVE = { timeout: 15_000 };

// Parallel viewport projects share haru_test, so every test names its own ingredients.
const unique = (name: string) => `${name} ${randomUUID().slice(0, 6)}`;

async function fill(field: Locator, value: string) {
  await waitForHydration(field);
  await field.fill(value);
  await expect(field).toHaveValue(value);
}

/** Creates an ingredient through the form and returns its detail page URL. */
async function addIngredient(
  page: Page,
  input: {
    name: string;
    baseUnit?: "Grams (g)" | "Millilitres (ml)" | "Pieces";
    gramsPerUnit?: string;
    threshold?: string;
  },
): Promise<string> {
  await gotoReady(page, "/inventory/new");
  await fill(page.getByRole("textbox", { name: "Name", exact: true }), input.name);
  if (input.baseUnit)
    await page.getByRole("combobox", { name: "Base unit" }).selectOption({ label: input.baseUnit });
  if (input.gramsPerUnit)
    await fill(page.getByRole("textbox", { name: /^Grams per/ }), input.gramsPerUnit);
  if (input.threshold)
    await fill(page.getByRole("textbox", { name: /^Low-stock threshold/ }), input.threshold);
  await page.getByRole("button", { name: "Add ingredient" }).click();
  await expect(page.getByRole("heading", { level: 1, name: input.name })).toBeVisible(AFTER_SAVE);
  return new URL(page.url()).pathname;
}

async function addPackSize(page: Page, size: string, unit: string, price?: string) {
  const form = page.getByRole("form", { name: "Add a pack size" });
  await fill(form.getByRole("textbox", { name: "Pack size", exact: true }), size);
  await form.getByRole("combobox", { name: "Pack size unit" }).selectOption({ label: unit });
  if (price) await fill(form.getByRole("textbox", { name: /Latest price per pack/ }), price);
  await form.getByRole("button", { name: "Add pack size" }).click();
  await expect(form.getByRole("status")).toHaveText("Pack size added.", AFTER_SAVE);
}

async function setOpeningStock(page: Page, detailPath: string, qty: string, costPer: string) {
  await gotoReady(page, detailPath);
  await page.getByRole("link", { name: "Set opening stock" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Set opening stock" })).toBeVisible();
  await fill(page.getByRole("textbox", { name: "Quantity", exact: true }), qty);
  await fill(page.getByRole("textbox", { name: /^Cost per/ }), costPer);
  await page.getByRole("button", { name: "Set opening stock" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Stock change recorded." })).toBeVisible(
    AFTER_SAVE,
  );
}

// Next keeps recently visited pages in the DOM, hidden (cacheComponents + Activity), so plain
// locators are limited to what's visible; role queries already skip hidden content.
// Next keeps recently visited pages in the DOM, hidden (cacheComponents + Activity), so plain
// locators are limited to what's visible; role queries already skip hidden content.
const stat = (page: Page, label: string) =>
  page
    .locator("dl > div")
    .filter({ visible: true })
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator("dd");

test.describe("M3: ingredients and pack sizes", () => {
  test("create Butter (g) with two pack sizes and Eggs (piece, 50 g), then edit the threshold", async ({
    page,
  }, testInfo) => {
    test.skip(
      ![360, 1280].includes(viewportWidth(page)),
      "journey runs at 360 and 1280 (ARCH §8.4)",
    );
    const butter = unique("Butter");
    const butterPath = await addIngredient(page, { name: butter, threshold: "500" });
    await addPackSize(page, "500", "g", "1100");
    await addPackSize(page, "1", "kg", "2100");
    const sizes = page.getByRole("list", { name: "Saved pack sizes" }).getByRole("listitem");
    await expect(sizes).toHaveCount(2);
    await expect(sizes.nth(0)).toContainText("500.0 g");
    await expect(sizes.nth(0)).toContainText("Rs. 1,100.00 per pack");
    await expect(sizes.nth(1)).toContainText("1 kg");
    await expect(stat(page, "In stock")).toHaveText("0.0 g");
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page, testInfo);

    const eggs = unique("Eggs");
    await addIngredient(page, { name: eggs, baseUnit: "Pieces", gramsPerUnit: "50" });
    await expect(page.getByText("50 g per piece")).toBeVisible();

    await gotoReady(page, `${butterPath}/edit`);
    const threshold = page.getByRole("textbox", { name: /^Low-stock threshold/ });
    await expect(threshold).toHaveValue("500");
    await fill(threshold, "750");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("heading", { level: 1, name: butter })).toBeVisible(AFTER_SAVE);
    await expect(stat(page, "Low-stock threshold")).toHaveText("750.0 g");

    // In the list: cards on phones, a table on desktop, with a low-stock badge (0 ≤ 750).
    await page.goto(`/inventory?q=${encodeURIComponent(butter)}`);
    if (isPhone(page)) {
      const card = page.getByRole("list", { name: "Ingredients" }).getByRole("listitem");
      await expect(card).toHaveCount(1);
      await expect(card).toContainText("Low stock");
      await expect(page.getByRole("table")).toBeHidden();
    } else {
      const row = page.getByRole("table").getByRole("row").filter({ hasText: butter });
      await expect(row).toContainText("Low stock");
      await expect(page.getByRole("list", { name: "Ingredients" })).toBeHidden();
    }
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page, testInfo);
  });

  test("validation: pieces need grams per piece; names are unique ignoring case", async ({
    page,
  }, testInfo) => {
    test.skip(viewportWidth(page) !== 1280, "form rules don't depend on width");
    await gotoReady(page, "/inventory/new");
    await fill(page.getByRole("textbox", { name: "Name", exact: true }), unique("Quail eggs"));
    await page.getByRole("combobox", { name: "Base unit" }).selectOption({ label: "Pieces" });
    await page.getByRole("button", { name: "Add ingredient" }).click();
    const grams = page.getByRole("textbox", { name: /^Grams per piece/ });
    await expect(grams).toHaveAttribute("aria-invalid", "true");
    await expect(grams).toHaveAccessibleDescription(/Enter the weight of one piece in grams/);
    await expect(page.getByRole("heading", { name: "Please fix 1 problem" })).toBeVisible();
    await expectNoAxeViolations(page, testInfo);

    const name = unique("Cardamom");
    await addIngredient(page, { name });
    await gotoReady(page, "/inventory/new");
    await fill(page.getByRole("textbox", { name: "Name", exact: true }), name.toUpperCase());
    await page.getByRole("button", { name: "Add ingredient" }).click();
    await expect(
      page.getByRole("textbox", { name: "Name", exact: true }),
    ).toHaveAccessibleDescription("An ingredient with this name already exists.", AFTER_SAVE);
  });
});

test.describe("M4: purchases, stock and the ledger", () => {
  test("G-04/G-05 through the UI: purchase with a price change, then waste", async ({
    page,
  }, testInfo) => {
    test.skip(
      ![360, 1280].includes(viewportWidth(page)),
      "journey runs at 360 and 1280 (ARCH §8.4)",
    );
    const name = unique("Butter");
    const path = await addIngredient(page, { name });
    await addPackSize(page, "500", "g", "1000");
    // G-04 start: 500 g at Rs. 2.00 / g = Rs. 2,000 per kg.
    await setOpeningStock(page, path, "500", "2000");
    await expect(stat(page, "In stock")).toHaveText("500.0 g");
    await expect(stat(page, "Average cost")).toHaveText("Rs. 2,000.00 / kg");

    await page.getByRole("link", { name: "Record purchase" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Record purchase" })).toBeVisible();
    const price = page.getByRole("textbox", { name: "Price per pack (Rs.)", exact: true });
    await expect(price).toHaveValue("1000.00");
    await fill(page.getByRole("textbox", { name: "Number of packs" }), "2");
    await fill(price, "1100");
    const preview = page.getByRole("complementary", { name: "Preview" });
    await expect(preview).toContainText("Rs. 2,200.00");
    await expect(preview).toContainText("500.0 g → 1.5 kg");
    await expect(preview).toContainText("Rs. 2,000.00 / kg → Rs. 2,133.33 / kg");
    await expect(page.getByText("Price changed from Rs. 1,000.00 to Rs. 1,100.00.")).toBeVisible();

    // Not confirmed: refused, with the error on the checkbox.
    await page.getByRole("button", { name: "Save purchase" }).click();
    const confirm = page.getByRole("checkbox", { name: /Yes, the price changed/ });
    await expect(confirm).toHaveAttribute("aria-invalid", "true");
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page, testInfo);
    await confirm.check();
    await page.getByRole("button", { name: "Save purchase" }).click();

    await expect(page.getByRole("status").filter({ hasText: "Purchase recorded." })).toBeVisible(
      AFTER_SAVE,
    );
    await expect(stat(page, "In stock")).toHaveText("1.5 kg");
    await expect(stat(page, "Average cost")).toHaveText("Rs. 2,133.33 / kg");
    await expect(stat(page, "Stock value")).toHaveText("Rs. 3,200.00");
    await expect(page.getByRole("list", { name: "Saved pack sizes" })).toContainText(
      "Rs. 1,100.00 per pack",
    );
    const history = isPhone(page)
      ? page.getByRole("list", { name: "Purchase history" })
      : page.getByRole("table", { name: "Purchase history" });
    await expect(history).toContainText("2 × 500.0 g");
    await expect(history).toContainText("New price");
    await expect(history).toContainText("Rs. 2,200.00");
    const ledger = isPhone(page)
      ? page.getByRole("list", { name: "Stock ledger" })
      : page.getByRole("table", { name: "Stock ledger" });
    await expect(ledger).toContainText("Purchase");
    await expect(ledger).toContainText("+1,000.0 g");

    // G-05: waste 300 g at the WAC.
    await page.getByRole("link", { name: "Adjust stock" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Adjust stock" })).toBeVisible();
    await waitForHydration(page.getByRole("radio", { name: "Record waste" }));
    await page.getByRole("radio", { name: "Record waste" }).check();
    await fill(page.getByRole("textbox", { name: "Quantity", exact: true }), "300");
    await fill(page.getByRole("textbox", { name: "Reason" }), "Melted in the heat");
    await expect(page.getByText("Stock 1,500.0 g → 1,200.0 g, value -Rs. 640.00.")).toBeVisible();
    await expectNoAxeViolations(page, testInfo);
    await page.getByRole("button", { name: "Record waste" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Stock change recorded." }),
    ).toBeVisible(AFTER_SAVE);
    await expect(stat(page, "In stock")).toHaveText("1.2 kg");
    await expect(stat(page, "Average cost")).toHaveText("Rs. 2,133.33 / kg");
    await expect(ledger).toContainText("Melted in the heat");
    await expect(ledger).toContainText("-Rs. 640.00");
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page, testInfo);
  });

  test("waste beyond the stock is refused with a clear message", async ({ page }) => {
    test.skip(
      viewportWidth(page) !== 1920,
      "one viewport is enough for the rule (spread across projects)",
    );
    const path = await addIngredient(page, { name: unique("Cocoa") });
    await setOpeningStock(page, path, "100", "3000");
    await gotoReady(page, `${path}/stock?kind=WASTE`);
    await fill(page.getByRole("textbox", { name: "Quantity", exact: true }), "150");
    await fill(page.getByRole("textbox", { name: "Reason" }), "Spilt");
    await page.getByRole("button", { name: "Record waste" }).click();
    const qty = page.getByRole("textbox", { name: "Quantity", exact: true });
    await expect(qty).toHaveAccessibleDescription(
      /Only 100\.0 g in stock\. Stock can't go below 0\./,
      AFTER_SAVE,
    );
    await gotoReady(page, path);
    await expect(stat(page, "In stock")).toHaveText("100.0 g");
  });

  test("double-clicking Save purchase records one purchase", async ({ page }) => {
    test.skip(
      viewportWidth(page) !== 1920,
      "one viewport is enough for the rule (spread across projects)",
    );
    const name = unique("Sugar");
    const path = await addIngredient(page, { name });
    const ingredientId = path.split("/").at(-1) ?? "";
    await gotoReady(page, `/inventory/purchases/new?ingredient=${ingredientId}`);
    await expect(page.getByRole("combobox", { name: "Pack size", exact: true })).toHaveValue("new");
    await fill(page.getByRole("textbox", { name: "Size of one pack" }), "1");
    await page.getByRole("combobox", { name: "New pack size unit" }).selectOption({ label: "kg" });
    await fill(page.getByRole("textbox", { name: "Price per pack (Rs.)", exact: true }), "400");
    await page.getByRole("button", { name: "Save purchase" }).dblclick();
    await expect(page.getByRole("status").filter({ hasText: "Purchase recorded." })).toBeVisible(
      AFTER_SAVE,
    );
    await expect(stat(page, "In stock")).toHaveText("1 kg");
    const prisma = createTestPrisma();
    try {
      expect(await prisma.ingredientPurchase.count({ where: { ingredientId } })).toBe(1);
      expect(await prisma.stockMovement.count({ where: { ingredientId } })).toBe(1);
      // "Save as a pack size" was on by default.
      expect(await prisma.purchaseOption.count({ where: { ingredientId } })).toBe(1);
    } finally {
      await prisma.$disconnect();
    }
  });
});

test("inventory pages fit every width and pass axe", async ({ page }, testInfo) => {
  const path = await addIngredient(page, { name: unique("Flour") });
  await addPackSize(page, "1", "kg", "300");
  const pages = [
    "/inventory",
    "/inventory/new",
    path,
    `${path}/edit`,
    `${path}/stock`,
    `/inventory/purchases/new?ingredient=${path.split("/").at(-1)}`,
  ];
  for (const target of pages) {
    await gotoReady(page, target);
    await expect(page, target).toHaveTitle(/· HARU Admin$/);
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page, testInfo);
  }
});

test("unknown ingredients show the branded not-found page", async ({ page }) => {
  test.skip(viewportWidth(page) !== 768, "routing doesn't depend on width");
  // Malformed ids are refused by proxy.ts with a real 404 status.
  expect((await page.goto("/inventory/not-an-id/edit"))?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  // A well-formed id that doesn't exist: the streamed page can only send a soft 404 (D-35).
  await page.goto("/inventory/01a14f16-fa63-754b-a04a-f9a039c5bf2a");
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
});
