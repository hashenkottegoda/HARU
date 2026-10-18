// M5 tasks T5.5–T5.8: the cookie type list and page, editing details, archiving, the recipe
// editor with its live cost panel, and version history (create, edit to v2, view and archive
// v1), with responsive and axe checks. The first tests
// seed their cookie type directly in haru_test; the editor journey goes through the UI.
import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createTestPrisma } from "../helpers/db";
import { SHARED_ADMIN } from "./fixtures/admins";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  gotoReady,
  waitForHydration,
} from "./helpers";

test.describe.configure({ timeout: 90_000 });
const AFTER_SAVE = { timeout: 15_000 };

/**
 * A cookie type with one version: 300 g flour priced from a pack (Rs. 300 per 1000 g) and
 * 100 g sugar with no price. Dough 400 g, 50 g cookies → Rs. 90 × 50 / 400 = Rs. 11.25 each.
 */
async function seedCookieType(name: string): Promise<string> {
  const prisma = createTestPrisma();
  try {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: SHARED_ADMIN.email } });
    const suffix = randomUUID().slice(0, 6);
    const ingredient = (ingredientName: string) =>
      prisma.ingredient.create({
        data: {
          name: `${ingredientName} ${suffix}`,
          nameKey: `${ingredientName} ${suffix}`.toLowerCase(),
          category: "OTHER",
          baseUnit: "G",
          gramsPerUnit: "1",
          createdById: admin.id,
        },
      });
    const flour = await ingredient("Flour");
    const sugar = await ingredient("Sugar");
    await prisma.purchaseOption.create({
      data: {
        ingredientId: flour.id,
        packSize: "1000",
        latestPrice: "300",
        latestPriceAt: new Date(),
        createdById: admin.id,
      },
    });
    const recipe = await prisma.recipe.create({
      data: { name, nameKey: name.toLowerCase(), createdById: admin.id },
    });
    const version = await prisma.recipeVersion.create({
      data: {
        recipeId: recipe.id,
        versionNumber: 1,
        standardCookieWeightG: "50",
        expectedYield: 8,
        estimatedDoughG: "400",
        idempotencyKey: randomUUID(),
        createdById: admin.id,
        lines: {
          create: [
            { ingredientId: flour.id, qty: "300", sortOrder: 0 },
            { ingredientId: sugar.id, qty: "100", sortOrder: 1 },
          ],
        },
      },
    });
    await prisma.recipe.update({
      where: { id: recipe.id },
      data: { currentVersionId: version.id },
    });
    return recipe.id;
  } finally {
    await prisma.$disconnect();
  }
}

test("list → cookie type → edit details → archive", async ({ page }, testInfo) => {
  const name = `Classic Chocolate Chip ${randomUUID().slice(0, 6)}`;
  const recipeId = await seedCookieType(name);

  await gotoReady(page, "/recipes");
  const card = page.getByRole("listitem").filter({ hasText: name });
  await expect(card.getByText("Version 1")).toBeVisible();
  await expect(card.getByText("Rs. 11.25")).toBeVisible();
  await expect(card.getByText("Missing prices")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  await card.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByText("Recipe version 1")).toBeVisible();
  await expect(page.getByText("Dough (estimated)")).toBeVisible();
  await expect(page.getByText("Some ingredients have no price yet")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  await page.getByRole("link", { name: "Edit details" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Edit cookie type" })).toBeVisible();
  const nameField = page.getByRole("textbox", { name: "Name" });
  await waitForHydration(nameField);
  await nameField.fill(`${name} v2`);
  await page.getByRole("textbox", { name: /Description/ }).fill("Brown butter, dark chocolate.");
  await expectNoAxeViolations(page, testInfo);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `${name} v2` })).toBeVisible(AFTER_SAVE);
  await expect(page.getByText("Brown butter, dark chocolate.")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(`/recipes/${recipeId}`);

  const archive = page.getByRole("button", { name: `Archive ${name} v2` });
  await waitForHydration(archive);
  await archive.click();
  await expect(page.getByRole("button", { name: `Restore ${name} v2` })).toBeVisible(AFTER_SAVE);
  await expect(page.getByText("Archived", { exact: true })).toBeVisible();

  await gotoReady(page, "/recipes");
  await expect(page.getByRole("link", { name: `${name} v2` })).toHaveCount(0);
  await gotoReady(page, "/recipes?archived=1");
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: `${name} v2` })
      .getByText("Archived"),
  ).toBeVisible();
});

test("a duplicate name is refused on the field", async ({ page }) => {
  const taken = `Oatmeal ${randomUUID().slice(0, 6)}`;
  await seedCookieType(taken);
  const recipeId = await seedCookieType(`Shortbread ${randomUUID().slice(0, 6)}`);
  await gotoReady(page, `/recipes/${recipeId}/edit`);
  const nameField = page.getByRole("textbox", { name: "Name" });
  await waitForHydration(nameField);
  await nameField.fill(taken.toUpperCase());
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(nameField).toHaveAccessibleDescription(
    /A cookie type with this name already exists/,
    AFTER_SAVE,
  );
});

test("an unknown cookie type is a 404", async ({ page }) => {
  expect((await page.goto("/recipes/not-a-uuid"))?.status()).toBe(404);
  await page.goto(`/recipes/${randomUUID()}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/not found/i);
});

/** G-10's ingredients, with a unique suffix: flour, butter, milk (1.03 g/ml), eggs (50 g). */
async function seedG10Ingredients() {
  const prisma = createTestPrisma();
  try {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: SHARED_ADMIN.email } });
    const suffix = randomUUID().slice(0, 6);
    const make = async (name: string, baseUnit: "G" | "ML" | "PIECE", gramsPerUnit: string) => {
      const full = `${name} ${suffix}`;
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
      return { id: row.id, name: full };
    };
    const flour = await make("Flour", "G", "1");
    // Only flour has a price: Rs. 300 per 1000 g pack.
    await prisma.purchaseOption.create({
      data: {
        ingredientId: flour.id,
        packSize: "1000",
        latestPrice: "300",
        latestPriceAt: new Date(),
        createdById: admin.id,
      },
    });
    return {
      flour,
      butter: await make("Butter", "G", "1"),
      milk: await make("Milk", "ML", "1.03"),
      eggs: await make("Eggs", "PIECE", "50"),
    };
  } finally {
    await prisma.$disconnect();
  }
}

async function fill(field: Locator, value: string) {
  await waitForHydration(field);
  await field.fill(value);
  await expect(field).toHaveValue(value);
}

async function addLine(page: Page, name: string, qty: string, unit?: string) {
  await fill(page.getByRole("searchbox", { name: "Search ingredients" }), name);
  await expect(page.getByRole("combobox", { name: "Ingredient to add" })).toHaveValue(/.+/);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const qtyField = page.getByRole("textbox", { name: `Quantity of ${name}` });
  await expect(qtyField).toBeFocused();
  await fill(qtyField, qty);
  if (unit)
    await page.getByRole("combobox", { name: `Unit for ${name}` }).selectOption({ label: unit });
}

test("create Classic Chocolate Chip with eggs, then save version 2", async ({ page }, testInfo) => {
  const ing = await seedG10Ingredients();
  const name = `Classic Chocolate Chip ${randomUUID().slice(0, 6)}`;

  await gotoReady(page, "/recipes");
  await page.getByRole("link", { name: "New cookie type" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "New cookie type" })).toBeVisible();
  await fill(page.getByRole("textbox", { name: "Name" }), name);
  await addLine(page, ing.flour.name, "300");
  await addLine(page, ing.butter.name, "0.2", "kg");
  await addLine(page, ing.milk.name, "50");
  await addLine(page, ing.eggs.name, "1.5");
  await fill(page.getByRole("textbox", { name: /^Cookie weight/ }), "50");
  // 1.5 eggs isn't a valid quantity yet, so the estimate leaves it out: 300 + 200 + 50 × 1.03
  // = 551.5 g, and the yield follows the suggestion: floor(551.5 / 50) = 11.
  await expect(page.getByText("Skip it to use the estimate: 551.5 g")).toBeVisible();
  await expect(page.getByRole("textbox", { name: /^Expected yield/ })).toHaveValue("11");
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  // Fractional pieces are refused in a standard recipe.
  await page.getByRole("button", { name: "Create cookie type" }).click();
  const eggsQty = page.getByRole("textbox", { name: `Quantity of ${ing.eggs.name}` });
  await expect(eggsQty).toHaveAccessibleDescription(/whole number of pieces/);
  await fill(eggsQty, "2");
  // G-10: 651.5 g → 13 cookies.
  await expect(page.getByText("Skip it to use the estimate: 651.5 g")).toBeVisible();
  await expect(page.getByRole("textbox", { name: /^Expected yield/ })).toHaveValue("13");
  // The live panel (G-10 in the UI): only flour is priced, 300 g × Rs. 0.30 = Rs. 90.
  const panel = page.getByRole("region", { name: "Estimate" });
  await expect(panel.getByText("651.5 g").first()).toBeVisible();
  await expect(panel.getByText("Base dough (using estimate)")).toBeVisible();
  await expect(panel.getByText("Rs. 90.00")).toBeVisible();
  // 90 × 50 / 651.5 = 6.907…
  await expect(panel.getByText("Rs. 6.91")).toBeVisible();
  await expect(panel.getByText("Missing prices")).toBeVisible();
  const lines = page.getByRole("listitem");
  await expect(lines.filter({ hasText: ing.flour.name }).getByText("Rs. 90.00")).toBeVisible();
  await expect(lines.filter({ hasText: ing.butter.name }).getByText("No price")).toBeVisible();
  await page.getByRole("button", { name: "Create cookie type" }).click();

  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible(AFTER_SAVE);
  await expect(page.getByRole("status")).toHaveText("Recipe saved as version 1.");
  await expect(page.getByText("Dough (estimated)")).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: "651.5 g" })).toBeVisible();
  const recipeId = new URL(page.url()).pathname.split("/")[2] ?? "";

  await page.getByRole("link", { name: "Edit recipe" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Edit recipe" })).toBeVisible();
  const flourQty = page.getByRole("textbox", { name: `Quantity of ${ing.flour.name}` });
  await expect(flourQty).toHaveValue("300");
  await expect(page.getByRole("textbox", { name: `Quantity of ${ing.butter.name}` })).toHaveValue(
    "200",
  );
  await fill(flourQty, "320");
  await fill(page.getByRole("textbox", { name: /^Measured dough weight/ }), "660");
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
  await page.getByRole("button", { name: "Save as new version" }).click();
  await expect(page.getByRole("status")).toHaveText("Recipe saved as version 2.", AFTER_SAVE);
  await expect(page.getByText("Recipe version 2")).toBeVisible();
  await expect(page.getByText("Dough (measured)", { exact: true })).toBeVisible();

  // The history lists both versions; version 1 opens read-only, exactly as saved.
  const history = page.getByRole("region", { name: "Version history" });
  await expect(history.getByRole("listitem")).toHaveCount(2);
  await expect(history.getByRole("listitem").first()).toContainText("Version 2");
  await expect(history.getByRole("listitem").first()).toContainText("Current");
  await expect(history.getByRole("button", { name: "Archive version 2" })).toHaveCount(0);
  await history.getByRole("link", { name: "Version 1" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `${name}: version 1` })).toBeVisible();
  const v1Lines = page.getByRole("region", { name: "Ingredients and cost" });
  await expect(v1Lines.getByText("300.0 g").filter({ visible: true })).toBeVisible();
  await expect(
    page.getByRole("term").filter({ hasText: "Base dough (using estimate)" }),
  ).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  // Archive version 1 (it isn't current), then restore it.
  const archiveV1 = page.getByRole("button", { name: "Archive version 1" });
  await waitForHydration(archiveV1);
  await archiveV1.click();
  await expect(page.getByRole("button", { name: "Restore version 1" })).toBeVisible(AFTER_SAVE);
  await expect(page.getByText("Archived", { exact: true })).toBeVisible();

  // Version 1 is unchanged.
  const prisma = createTestPrisma();
  try {
    const versions = await prisma.recipeVersion.findMany({
      where: { recipeId },
      orderBy: { versionNumber: "asc" },
      include: { lines: { orderBy: { sortOrder: "asc" } } },
    });
    expect(versions.map((v) => v.lines[0]?.qty.toString())).toEqual(["300", "320"]);
    expect(versions.map((v) => v.archivedAt !== null)).toEqual([true, false]);
    expect(
      versions.map((v) => [v.estimatedDoughG.toString(), v.measuredDoughG?.toString() ?? null]),
    ).toEqual([
      ["651.5", null],
      ["671.5", "660"],
    ]);
  } finally {
    await prisma.$disconnect();
  }
});
