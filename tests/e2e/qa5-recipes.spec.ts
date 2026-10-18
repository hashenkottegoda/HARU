// QA (M5 T5.5–T5.8, qa5b) independent e2e checks for the recipe pages: long unbroken names at
// all four widths (overflow + axe), ids that don't belong together, a stale editor, double
// submit, archived ingredients in the editor, and focus after add/remove line and failed submit.
// Cookie types are seeded straight into haru_test (lines in the version's own insert, as the
// D-37 triggers require); every edit goes through the UI.
import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createTestPrisma } from "../helpers/db";
import { SHARED_ADMIN } from "./fixtures/admins";
import { expectNoAxeViolations, gotoReady, waitForHydration } from "./helpers";

test.describe.configure({ timeout: 120_000 });
const AFTER_SAVE = { timeout: 15_000 };

/** A name with no spaces, padded to `length` (100 is the longest allowed), unique per run. */
function unbroken(prefix: string, length = 100): string {
  return `${prefix}${randomUUID().replace(/-/g, "")}`.padEnd(length, "x").slice(0, length);
}

async function fill(field: Locator, value: string) {
  await waitForHydration(field);
  await field.fill(value);
  await expect(field).toHaveValue(value);
}

type Seeded = {
  recipeId: string;
  versionId: string;
  ingredients: { id: string; name: string }[];
};

/**
 * A cookie type with version 1: flour 300 g (Rs. 300 per 1000 g pack) and eggs 2 (no price),
 * each line with a note. Dough 300 + 2 × 50 = 400 g.
 */
async function seed(
  opts: {
    name?: string;
    ingredientName?: (base: string) => string;
    note?: string;
    notes?: string;
  } = {},
): Promise<Seeded> {
  const prisma = createTestPrisma();
  try {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: SHARED_ADMIN.email } });
    const suffix = randomUUID().slice(0, 6);
    const make = async (base: string, baseUnit: "G" | "PIECE", gramsPerUnit: string) => {
      const name = opts.ingredientName?.(base) ?? `${base} ${suffix}`;
      const row = await prisma.ingredient.create({
        data: {
          name,
          nameKey: name.toLowerCase(),
          category: "OTHER",
          baseUnit,
          gramsPerUnit,
          createdById: admin.id,
        },
      });
      return { id: row.id, name };
    };
    const flour = await make("Flour", "G", "1");
    const eggs = await make("Eggs", "PIECE", "50");
    await prisma.purchaseOption.create({
      data: {
        ingredientId: flour.id,
        packSize: "1000",
        latestPrice: "300",
        latestPriceAt: new Date(),
        createdById: admin.id,
      },
    });
    const name = opts.name ?? `QA5b Cookie ${suffix}`;
    const recipe = await prisma.recipe.create({
      data: { name, nameKey: name.toLowerCase(), description: opts.notes, createdById: admin.id },
    });
    const version = await prisma.recipeVersion.create({
      data: {
        recipeId: recipe.id,
        versionNumber: 1,
        standardCookieWeightG: "50",
        expectedYield: 8,
        estimatedDoughG: "400",
        notes: opts.notes,
        idempotencyKey: randomUUID(),
        createdById: admin.id,
        lines: {
          create: [
            { ingredientId: flour.id, qty: "300", sortOrder: 0, note: opts.note },
            { ingredientId: eggs.id, qty: "2", sortOrder: 1, note: opts.note },
          ],
        },
      },
    });
    await prisma.recipe.update({
      where: { id: recipe.id },
      data: { currentVersionId: version.id },
    });
    return { recipeId: recipe.id, versionId: version.id, ingredients: [flour, eggs] };
  } finally {
    await prisma.$disconnect();
  }
}

async function versionCount(recipeId: string): Promise<number> {
  const prisma = createTestPrisma();
  try {
    return await prisma.recipeVersion.count({ where: { recipeId } });
  } finally {
    await prisma.$disconnect();
  }
}

async function archiveIngredient(id: string) {
  const prisma = createTestPrisma();
  try {
    await prisma.ingredient.update({ where: { id }, data: { archivedAt: new Date() } });
  } finally {
    await prisma.$disconnect();
  }
}

/** The deepest element sticking out past the viewport, described, or null if none does. */
async function widestOverflow(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const width = window.innerWidth;
    if (document.documentElement.scrollWidth <= width) return null;
    const out = [...document.querySelectorAll<HTMLElement>("main *")].filter(
      (el) => el.getBoundingClientRect().right > width + 1,
    );
    const leaf = out.filter((el) => !out.some((other) => other !== el && el.contains(other)));
    return `scrollWidth ${document.documentElement.scrollWidth} > ${width}: ${leaf
      .slice(0, 3)
      .map(
        (el) =>
          `<${el.tagName.toLowerCase()} class="${el.className}">${(el.textContent ?? "").slice(0, 40)}`,
      )
      .join(" | ")}`;
  });
}

test("long unbroken names and notes fit every recipe page at every width", async ({
  page,
}, testInfo) => {
  const name = unbroken("Qa5bCookie");
  const seeded = await seed({
    name,
    ingredientName: (base) => unbroken(`Qa5b${base}`),
    note: unbroken("Note", 200),
    notes: unbroken("Notes", 1000),
  });
  const paths = [
    "/recipes",
    `/recipes/${seeded.recipeId}`,
    `/recipes/${seeded.recipeId}/edit`,
    `/recipes/${seeded.recipeId}/versions/${seeded.versionId}`,
    `/recipes/${seeded.recipeId}/versions/new`,
    "/recipes/new",
  ];
  for (const path of paths) {
    await gotoReady(page, path);
    expect.soft(await widestOverflow(page), `overflow on ${path}`).toBeNull();
    await expectNoAxeViolations(page, testInfo);
  }
  // The editor lines and the picker with long names, after adding one more line.
  await gotoReady(page, "/recipes/new");
  const search = page.getByRole("searchbox", { name: "Search ingredients" });
  await fill(search, seeded.ingredients[0]?.name ?? "");
  await search.press("Enter");
  await expect(
    page.getByRole("textbox", { name: `Quantity of ${seeded.ingredients[0]?.name}` }),
  ).toBeFocused();
  expect(await widestOverflow(page), "overflow in the editor after adding a line").toBeNull();
});

test("a version id from another cookie type, or malformed ids, are not found", async ({ page }) => {
  const a = await seed();
  const b = await seed();
  await page.goto(`/recipes/${a.recipeId}/versions/${b.versionId}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/not found/i);
  await page.goto(`/recipes/${a.recipeId}/versions/${randomUUID()}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/not found/i);
  expect((await page.goto(`/recipes/${a.recipeId}/versions/nope`))?.status()).toBe(404);
  expect((await page.goto(`/recipes/nope/versions/new`))?.status()).toBe(404);
  await page.goto(`/recipes/${randomUUID()}/versions/new`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/not found/i);
  await page.goto(`/recipes/${randomUUID()}/edit`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/not found/i);
});

test("a stale editor is refused with a focused message and saves nothing", async ({ page }) => {
  const seeded = await seed();
  const flour = seeded.ingredients[0]?.name ?? "";
  const other = await page.context().newPage();
  try {
    await gotoReady(page, `/recipes/${seeded.recipeId}/versions/new`);
    await gotoReady(other, `/recipes/${seeded.recipeId}/versions/new`);

    await fill(other.getByRole("textbox", { name: `Quantity of ${flour}` }), "310");
    await other.getByRole("button", { name: "Save as new version" }).click();
    await expect(other.getByRole("status")).toHaveText("Recipe saved as version 2.", AFTER_SAVE);

    await fill(page.getByRole("textbox", { name: `Quantity of ${flour}` }), "320");
    await page.getByRole("button", { name: "Save as new version" }).click();
    const alert = page.getByRole("alert").filter({ hasText: /changed after you opened it/ });
    await expect(alert).toBeVisible(AFTER_SAVE);
    await expect(alert).toBeFocused();
    expect(await versionCount(seeded.recipeId)).toBe(2);
  } finally {
    await other.close();
  }
});

test("double-clicking save creates exactly one new version", async ({ page }) => {
  const seeded = await seed();
  const flour = seeded.ingredients[0]?.name ?? "";
  await gotoReady(page, `/recipes/${seeded.recipeId}/versions/new`);
  await fill(page.getByRole("textbox", { name: `Quantity of ${flour}` }), "330");
  await page.getByRole("button", { name: "Save as new version" }).dblclick();
  await expect(page.getByRole("status")).toHaveText("Recipe saved as version 2.", AFTER_SAVE);
  expect(await versionCount(seeded.recipeId)).toBe(2);
});

test("an ingredient archived since v1 is flagged, can't be re-added, and stays in v1", async ({
  page,
}, testInfo) => {
  const seeded = await seed();
  const eggs = seeded.ingredients[1] as { id: string; name: string };
  await archiveIngredient(eggs.id);

  await gotoReady(page, `/recipes/${seeded.recipeId}/versions/new`);
  const eggsLine = page.getByRole("listitem").filter({ hasText: eggs.name });
  await expect(eggsLine.getByText(`${eggs.name} is archived`)).toBeVisible();
  await expect(
    page
      .getByRole("combobox", { name: "Ingredient to add" })
      .locator("option", { hasText: eggs.name }),
  ).toHaveCount(0);
  await expectNoAxeViolations(page, testInfo);

  // Saving with it is refused by the server on that line.
  await page.getByRole("button", { name: "Save as new version" }).click();
  const eggsQty = page.getByRole("textbox", { name: `Quantity of ${eggs.name}` });
  // The server's refusal arrived: the summary lists it, linked to the line's quantity field.
  const summaryLink = page.getByRole("link", { name: /ingredient: .* is archived/ });
  await expect(summaryLink).toBeVisible(AFTER_SAVE);
  await expect(summaryLink).toHaveAttribute("href", "#lines.1.qty");
  // The line's error must be announced with its field (aria-describedby), not only shown.
  await expect(eggsQty).toHaveAccessibleDescription(/archived/, AFTER_SAVE);
  expect(await versionCount(seeded.recipeId)).toBe(1);
});

test("removing the archived line lets v2 save, and v1 still shows it with a badge", async ({
  page,
}) => {
  const seeded = await seed();
  const [flour, eggs] = seeded.ingredients as [
    { id: string; name: string },
    { id: string; name: string },
  ];
  await archiveIngredient(eggs.id);

  await gotoReady(page, `/recipes/${seeded.recipeId}/versions/new`);
  const remove = page.getByRole("button", { name: `Remove ${eggs.name}` });
  await waitForHydration(remove);
  await remove.click();
  await expect(page.getByRole("textbox", { name: `Quantity of ${eggs.name}` })).toHaveCount(0);
  await page.getByRole("button", { name: "Save as new version" }).click();
  await expect(page.getByRole("status")).toHaveText("Recipe saved as version 2.", AFTER_SAVE);

  await gotoReady(page, `/recipes/${seeded.recipeId}/versions/${seeded.versionId}`);
  const lines = page.getByRole("region", { name: "Ingredients and cost" });
  await expect(lines.getByText(eggs.name).filter({ visible: true })).toBeVisible();
  await expect(
    lines.getByText("Archived", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await expect(lines.getByText(flour.name).filter({ visible: true })).toBeVisible();
});

test("keyboard focus stays in the form after removing a line", async ({ page }) => {
  const seeded = await seed();
  const flour = seeded.ingredients[0]?.name ?? "";
  await gotoReady(page, `/recipes/${seeded.recipeId}/versions/new`);
  const remove = page.getByRole("button", { name: `Remove ${flour}` });
  await waitForHydration(remove);
  await remove.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: `Quantity of ${flour}` })).toHaveCount(0);
  // WCAG 2.4.3: focus must not fall back to <body> when the focused button disappears.
  const focusedTag = await page.evaluate(() => document.activeElement?.tagName ?? "NONE");
  expect(focusedTag, "focus after removing a line").not.toBe("BODY");
});

test("a failed create focuses the error summary, and its links reach the fields", async ({
  page,
}) => {
  await seed();
  await gotoReady(page, "/recipes/new");
  const submit = page.getByRole("button", { name: "Create cookie type" });
  await waitForHydration(submit);
  await submit.click();
  const summary = page.getByRole("heading", { name: /Please fix \d+ problems/ });
  await expect(summary).toBeVisible();
  // ARCH §7.5: the error summary at the top of the form receives focus on a failed submit.
  const focused = await page.evaluate(
    () => `${document.activeElement?.tagName} #${document.activeElement?.id}`,
  );
  expect(focused, "focus after a failed submit").toMatch(/^DIV /);
  await expect(page.locator(":focus")).toContainText(/Please fix/);
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveAccessibleDescription(
    /Enter a name/,
  );
  await expect(
    page.getByRole("combobox", { name: "Ingredient to add" }),
  ).toHaveAccessibleDescription(/Add at least one ingredient/);
  await page.getByRole("link", { name: /Ingredients: Add at least one ingredient/ }).click();
  await expect(page).toHaveURL(/#add-ingredient$/);
});

test("fractional pieces typed after a whole number are refused on that line only", async ({
  page,
}) => {
  const seeded = await seed();
  const [flour, eggs] = seeded.ingredients as [
    { id: string; name: string },
    { id: string; name: string },
  ];
  await gotoReady(page, `/recipes/${seeded.recipeId}/versions/new`);
  await fill(page.getByRole("textbox", { name: `Quantity of ${eggs.name}` }), "2.5");
  await fill(page.getByRole("textbox", { name: `Quantity of ${flour.name}` }), "1e3");
  await page.getByRole("button", { name: "Save as new version" }).click();
  await expect(
    page.getByRole("textbox", { name: `Quantity of ${eggs.name}` }),
  ).toHaveAccessibleDescription(/whole number of pieces/);
  await expect(page.getByRole("textbox", { name: `Quantity of ${flour.name}` })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  expect(await versionCount(seeded.recipeId)).toBe(1);
});
