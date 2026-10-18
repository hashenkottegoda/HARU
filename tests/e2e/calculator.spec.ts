// M6 tasks T6.1–T6.4: the calculator (ARCH §4.8). G-01/G-02/G-03 reproduced in the UI, no stock
// movements, the URL keeps the numbers, save → view → recalculate → saved list → archive, at 4
// widths with overflow and axe checks.
import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { formatLKR } from "../../src/lib/money";
import { createTestPrisma } from "../helpers/db";
import { SHARED_ADMIN } from "./fixtures/admins";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  gotoReady,
  waitForHydration,
} from "./helpers";

test.describe.configure({ timeout: 90_000 });

/**
 * The plan's example: base dough 600 g (550 g flour + 1 egg of 50 g), 12 cookies of 50 g.
 * Flour Rs. 300 per 1000 g pack, eggs Rs. 60 each; nothing in stock.
 */
async function seedPlanExample(name: string) {
  const prisma = createTestPrisma();
  try {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: SHARED_ADMIN.email } });
    const suffix = randomUUID().slice(0, 6);
    const make = async (
      base: string,
      baseUnit: "G" | "PIECE",
      gramsPerUnit: string,
      pack: string,
      price: string,
    ) => {
      const full = `${base} ${suffix}`;
      const row = await prisma.ingredient.create({
        data: {
          name: full,
          nameKey: full.toLowerCase(),
          category: "OTHER",
          baseUnit,
          gramsPerUnit,
          createdById: admin.id,
        },
      });
      await prisma.purchaseOption.create({
        data: {
          ingredientId: row.id,
          packSize: pack,
          latestPrice: price,
          latestPriceAt: new Date(),
          createdById: admin.id,
        },
      });
      return { id: row.id, name: full };
    };
    const flour = await make("Flour", "G", "1", "1000", "300");
    const eggs = await make("Eggs", "PIECE", "50", "1", "60");
    const recipe = await prisma.recipe.create({
      data: { name, nameKey: name.toLowerCase(), createdById: admin.id },
    });
    const version = await prisma.recipeVersion.create({
      data: {
        recipeId: recipe.id,
        versionNumber: 1,
        standardCookieWeightG: "50",
        expectedYield: 12,
        estimatedDoughG: "600",
        idempotencyKey: randomUUID(),
        createdById: admin.id,
        lines: {
          create: [
            { ingredientId: flour.id, qty: "550", sortOrder: 0 },
            { ingredientId: eggs.id, qty: "1", sortOrder: 1 },
          ],
        },
      },
    });
    await prisma.recipe.update({
      where: { id: recipe.id },
      data: { currentVersionId: version.id },
    });
    return { recipeId: recipe.id, flour, eggs };
  } finally {
    await prisma.$disconnect();
  }
}

/** Movements of this test's own ingredients (other specs write movements in parallel). */
async function movementCount(ingredientIds: string[]) {
  const prisma = createTestPrisma();
  try {
    return await prisma.stockMovement.count({ where: { ingredientId: { in: ingredientIds } } });
  } finally {
    await prisma.$disconnect();
  }
}

const figure = (page: Page, label: string) =>
  page.getByRole("term").filter({ hasText: label }).locator("xpath=following-sibling::dd[1]");

async function fill(field: Locator, value: string) {
  await waitForHydration(field);
  await field.fill(value);
  await expect(field).toHaveValue(value);
}

test("G-01, G-02 and G-03 in the calculator, without touching stock", async ({
  page,
}, testInfo) => {
  const name = `Plan Example ${randomUUID().slice(0, 6)}`;
  const { recipeId, flour, eggs } = await seedPlanExample(name);
  const movementsBefore = await movementCount([flour.id, eggs.id]);

  await gotoReady(page, "/calculator");
  const type = page.getByRole("combobox", { name: "Cookie type" });
  await waitForHydration(type);
  await type.selectOption({ label: name });
  await expect(page.getByRole("heading", { level: 2, name: `${name}, version 1` })).toBeVisible();

  // G-01: defaults are the recipe's own 12 × 50 g → 600 g, factor 1.0000.
  await expect(page.getByRole("textbox", { name: "Cookies planned" })).toHaveValue("12");
  await expect(figure(page, "Total dough")).toHaveText("600.0 g");
  await expect(figure(page, "Factor")).toHaveText("1.0000");

  // G-02 and G-03: 12 × 70 g → 840 g, factor 1.4000, 1.4 eggs costed as 2 (Rs. 120.00).
  await fill(page.getByRole("textbox", { name: /^Raw weight per cookie/ }), "70");
  await expect(figure(page, "Total dough")).toHaveText("840.0 g");
  await expect(figure(page, "Factor")).toHaveText("1.4000");
  const eggRow = page.getByRole("row").filter({ hasText: eggs.name });
  const eggCard = page.getByRole("listitem").filter({ hasText: eggs.name });
  const egg = (await eggRow.isVisible()) ? eggRow : eggCard;
  await expect(egg.getByText("1.4 pcs")).toBeVisible();
  await expect(egg.getByText("costed as 2 pcs")).toBeVisible();
  await expect(egg.getByText("Rs. 120.00")).toBeVisible();
  // Flour 550 × 840 / 600 = 770 g × Rs. 0.30 = Rs. 231.00; total Rs. 351.00 / 12 = Rs. 29.25.
  await expect(figure(page, "Ingredient cost")).toHaveText("Rs. 351.00");
  await expect(figure(page, "Cost per cookie")).toHaveText("Rs. 29.25");
  // Nothing in stock: warnings only.
  await expect(page.getByText("2 ingredients are short in stock.", { exact: false })).toBeVisible();
  const flourRow = (await eggRow.isVisible())
    ? page.getByRole("row").filter({ hasText: flour.name })
    : page.getByRole("listitem").filter({ hasText: flour.name });
  await expect(flourRow.getByText("Short by 770.0 g")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  // Save: the server recomputes from the inputs and keeps a snapshot.
  const calcName = `Saturday market ${randomUUID().slice(0, 6)}`;
  const save = page.getByRole("form", { name: "Save calculation" });
  await fill(save.getByRole("textbox", { name: /^Name/ }), calcName);
  await save.getByRole("button", { name: "Save calculation" }).click();
  await expect(save.getByRole("status")).toContainText("Calculation saved.", { timeout: 15_000 });
  const prisma = createTestPrisma();
  try {
    const saved = await prisma.recipeCalculation.findFirstOrThrow({
      where: { name: calcName, recipeVersion: { recipeId } },
    });
    expect([saved.totalDoughG.toString(), saved.ingredientCost.toString()]).toEqual(["840", "351"]);
  } finally {
    await prisma.$disconnect();
  }

  // The URL keeps the numbers, so a reload (or a shared link) shows the same calculation.
  await expect(page).toHaveURL(new RegExp(`type=${recipeId}.*weight=70`));
  await page.reload();
  await expect(page.getByRole("textbox", { name: /^Raw weight per cookie/ })).toHaveValue("70");
  await expect(figure(page, "Total dough")).toHaveText("840.0 g");

  // Invalid input shows an error and no results.
  await fill(page.getByRole("textbox", { name: "Cookies planned" }), "1.5");
  await expect(page.getByRole("textbox", { name: "Cookies planned" })).toHaveAccessibleDescription(
    /whole number of cookies/,
  );
  await expect(
    page.getByText("Enter the number of cookies and the weight per cookie"),
  ).toBeVisible();

  expect(await movementCount([flour.id, eggs.id])).toBe(movementsBefore);
});

test("save → view as saved → recalculate → saved list → archive", async ({ page }, testInfo) => {
  const name = `Plan Example ${randomUUID().slice(0, 6)}`;
  const { recipeId, eggs } = await seedPlanExample(name);
  const calcName = `Weekend order ${randomUUID().slice(0, 6)}`;

  await gotoReady(page, `/calculator?type=${recipeId}`);
  await fill(page.getByRole("textbox", { name: /^Raw weight per cookie/ }), "70");
  // An expected oven time adds an oven estimate (§4.10).
  await fill(page.getByRole("textbox", { name: /^Expected oven time/ }), "45");
  await expect(figure(page, "Oven cost (estimate)")).toBeVisible();
  await expect(figure(page, "Cost per cookie, with oven")).toBeVisible();
  const save = page.getByRole("form", { name: "Save calculation" });
  await fill(save.getByRole("textbox", { name: /^Name/ }), calcName);
  await save.getByRole("button", { name: "Save calculation" }).click();
  await save.getByRole("link", { name: "View it" }).click({ timeout: 15_000 });

  // The saved view: the numbers as saved, read-only. The oven rate is a shared setting that
  // settings.spec.ts changes while other tests run, so the oven figures come from the snapshot.
  await expect(page.getByRole("heading", { level: 1, name: calcName })).toBeVisible();
  await expect(figure(page, "Total dough")).toHaveText("840.0 g");
  await expect(figure(page, "Factor")).toHaveText("1.4000");
  await expect(figure(page, "Ingredient cost")).toHaveText("Rs. 351.00");
  const prisma = createTestPrisma();
  try {
    const saved = await prisma.recipeCalculation.findFirstOrThrow({
      where: { name: calcName },
      include: { costSnapshots: { where: { component: "OVEN" } } },
    });
    expect(saved.expectedOvenMinutes).toBe(45);
    await expect(figure(page, "Oven cost (45 min, estimate)")).toHaveText(
      formatLKR(saved.costSnapshots[0]?.amount.toString() ?? "-1"),
    );
    await expect(figure(page, "Cost per cookie, with oven")).toHaveText(
      formatLKR(saved.costPerCookie.toString()),
    );
  } finally {
    await prisma.$disconnect();
  }
  await expect(page.getByText(eggs.name).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("costed as 2 pcs").filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  // Recalculate opens the calculator with the same inputs (a new, temporary calculation).
  await page.getByRole("link", { name: "Recalculate with current prices" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Calculator" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: /^Raw weight per cookie/ })).toHaveValue("70");
  await expect(page.getByRole("textbox", { name: /^Expected oven time/ })).toHaveValue("45");
  await expect(figure(page, "Total dough")).toHaveText("840.0 g");

  // The saved list, then archive from the view.
  await page.getByRole("link", { name: "Saved calculations" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Saved calculations" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
  await page.getByRole("link", { name: calcName }).filter({ visible: true }).click();
  const archive = page.getByRole("button", { name: `Archive ${calcName}` });
  await waitForHydration(archive);
  await archive.click();
  await expect(page.getByRole("button", { name: `Restore ${calcName}` })).toBeVisible({
    timeout: 15_000,
  });
  await gotoReady(page, "/calculator/saved");
  await expect(page.getByRole("link", { name: calcName })).toHaveCount(0);
});

test("print sheets: temporary and saved, costs optional, A4 and phone", async ({
  page,
}, testInfo) => {
  const name = `Plan Example ${randomUUID().slice(0, 6)}`;
  const { recipeId } = await seedPlanExample(name);
  const calcName = `Market sheet ${randomUUID().slice(0, 6)}`;

  await gotoReady(page, `/calculator?type=${recipeId}`);
  await fill(page.getByRole("textbox", { name: /^Raw weight per cookie/ }), "70");
  await page.getByRole("link", { name: "Print or share" }).click();

  // The temporary sheet, recomputed on the server; costs are off by default.
  const sheet = page.getByRole("article");
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  // The logo is decorative next to the printed "HARU Cookies".
  await expect(sheet.locator("header img")).toBeVisible();
  await expect(sheet.getByText("HARU Cookies", { exact: true })).toBeVisible();
  await expect(sheet.getByRole("row").filter({ hasText: "Eggs" })).toContainText("1.4 pcs");
  await expect(sheet.getByRole("row").filter({ hasText: "Eggs" })).toContainText("use 2 pcs");
  await expect(sheet.getByRole("columnheader", { name: "Cost" })).toHaveCount(0);
  await expect(sheet.getByText("840.0 g")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  await page.getByRole("link", { name: "Show costs" }).click();
  await expect(sheet.getByRole("columnheader", { name: "Cost" })).toBeVisible();
  await expect(sheet.getByText("Rs. 351.00")).toBeVisible();
  await expect(sheet.getByText("Rs. 29.25")).toBeVisible();

  // On paper: only the sheet, and it fits an A4 page (794 px at 96 dpi).
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Print" })).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Quick actions" })).toBeHidden();
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 794, height: 1123 });
  await expectNoHorizontalOverflow(page);
  if (viewport) await page.setViewportSize(viewport);
  await page.emulateMedia({ media: "screen" });

  // The saved sheet comes from the snapshot.
  await gotoReady(page, `/calculator?type=${recipeId}`);
  await fill(page.getByRole("textbox", { name: /^Raw weight per cookie/ }), "70");
  const save = page.getByRole("form", { name: "Save calculation" });
  await fill(save.getByRole("textbox", { name: /^Name/ }), calcName);
  await save.getByRole("button", { name: "Save calculation" }).click();
  await save.getByRole("link", { name: "View it" }).click({ timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 1, name: calcName })).toBeVisible();
  await page.getByRole("link", { name: "Print or share" }).click();
  await expect(page.getByRole("heading", { level: 1, name: calcName })).toBeVisible();
  await expect(page.getByRole("article")).toContainText("saved");
  await expect(page.getByRole("button", { name: /^(Share|Copy as text)$/ })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
});
