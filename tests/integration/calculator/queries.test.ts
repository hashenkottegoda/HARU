// M6 task T6.1: the calculator's reads (ARCH §4.8). It never writes: no stock movements, ever.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getCalculatorData, getTemporarySheet } from "@/features/calculator/queries";
import {
  createCookieType,
  saveRecipeVersion,
  setCookieTypeArchived,
  setRecipeVersionArchived,
} from "@/features/recipes/service";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin } from "../../helpers/auth";
import { buy, makeIngredient, makeOption } from "../../helpers/inventory";
import { cookieTypeInput, versionInput } from "../../helpers/recipes";

const prisma = createTestPrisma();
let admin: { id: string };
let flour: string;
let eggs: string;

beforeAll(async () => {
  admin = await newAdmin({ name: "Calculator User" });
});
beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, ingredients, purchase_options, ingredient_purchases, stock_movements CASCADE`;
  flour = await makeIngredient(admin.id, { name: "Flour", category: "FLOUR_GRAIN" });
  eggs = await makeIngredient(admin.id, {
    name: "Eggs",
    category: "EGG",
    baseUnit: "PIECE",
    gramsPerUnit: "50",
  });
  // 2000 g flour in stock at Rs. 0.30/g; eggs only priced from a pack (Rs. 600 for 10).
  await buy(admin.id, { ingredientId: flour, newPackSize: "2000", pricePerPack: "600" });
  await makeOption(admin.id, eggs, { packSize: "10", packUnit: "piece", latestPrice: "600" });
});
afterAll(async () => {
  await prisma.$disconnect();
});

function unwrap<T>(result: { ok: true; data: T } | { ok: false; code: string; message: string }) {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.data;
}

/** G-01's base: 550 g flour + 1 egg (50 g) = 600 g, 12 cookies of 50 g. */
async function planExample(name = "Plan Example") {
  return unwrap(
    await createCookieType(
      cookieTypeInput(
        [
          { ingredientId: flour, qty: "550", unit: "g" },
          { ingredientId: eggs, qty: "1", unit: "piece" },
        ],
        { name },
      ),
      admin.id,
    ),
  );
}

describe("getCalculatorData", () => {
  it("lists cookie types and returns nothing to scale until one is chosen", async () => {
    await planExample();
    const data = await getCalculatorData({});
    expect(data.cookieTypes.map((t) => t.name)).toEqual(["Plan Example"]);
    expect(data.recipe).toBeNull();
    expect(data.versions).toEqual([]);
  });

  it("returns the current version's lines with unit cost, source and stock", async () => {
    const { recipeId, versionId } = await planExample();
    const data = await getCalculatorData({ type: recipeId });
    expect(data.versions).toEqual([{ id: versionId, versionNumber: 1, isCurrent: true }]);
    expect(data.recipe).toMatchObject({
      recipeId,
      recipeName: "Plan Example",
      versionId,
      versionNumber: 1,
      isCurrent: true,
      baseDoughG: "600.0000",
      standardCookieWeightG: "50",
      expectedYield: 12,
    });
    expect(data.recipe?.lines).toEqual([
      {
        ingredientId: flour,
        name: "Flour",
        baseUnit: "G",
        qty: "550",
        unitCost: "0.3",
        costSource: "WAC",
        stockQty: "2000",
      },
      {
        ingredientId: eggs,
        name: "Eggs",
        baseUnit: "PIECE",
        qty: "1",
        unitCost: "60",
        costSource: "LATEST_PRICE",
        stockQty: "0",
      },
    ]);
  });

  it("opens an older version on request, but falls back to the current one when it can't", async () => {
    const { recipeId, versionId: v1 } = await planExample();
    const v2 = unwrap(
      await saveRecipeVersion(
        versionInput(recipeId, v1, [{ ingredientId: flour, qty: "600", unit: "g" }]),
        admin.id,
      ),
    );
    const other = await planExample("Other");

    expect((await getCalculatorData({ type: recipeId, version: v1 })).recipe?.versionId).toBe(v1);
    // A version of another cookie type, or an unknown one: the current version.
    for (const version of [other.versionId, randomUUID()]) {
      expect((await getCalculatorData({ type: recipeId, version })).recipe?.versionId).toBe(
        v2.versionId,
      );
    }
    // Archived versions are hidden from the picker and can't be chosen.
    unwrap(await setRecipeVersionArchived(v1, true));
    const data = await getCalculatorData({ type: recipeId, version: v1 });
    expect(data.recipe?.versionId).toBe(v2.versionId);
    expect(data.versions.map((v) => v.versionNumber)).toEqual([2]);
  });

  it("leaves out archived cookie types and unknown ones", async () => {
    const { recipeId } = await planExample();
    unwrap(await setCookieTypeArchived(recipeId, true));
    const data = await getCalculatorData({ type: recipeId });
    expect(data.cookieTypes).toEqual([]);
    expect(data.recipe).toBeNull();
    expect((await getCalculatorData({ type: randomUUID() })).recipe).toBeNull();
  });

  it("never writes a stock movement", async () => {
    const { recipeId } = await planExample();
    const before = await prisma.stockMovement.count();
    await getCalculatorData({ type: recipeId });
    await getTemporarySheet({ type: recipeId, cookies: "1000", weight: "500" });
    expect(await prisma.stockMovement.count()).toBe(before);
  });
});

describe("getTemporarySheet", () => {
  it("recomputes the sheet on the server from the URL (G-02/G-03)", async () => {
    const { recipeId, versionId } = await planExample();
    const sheet = await getTemporarySheet({ type: recipeId, cookies: "12", weight: "70" });
    expect(sheet).toMatchObject({
      title: "Plan Example",
      recipeName: "Plan Example",
      versionNumber: 1,
      cookies: 12,
      cookieWeightG: "70.0000",
      totalDoughG: "840",
      ingredientCost: "351",
      costPerCookie: "29.25",
      complete: true,
      savedAt: null,
    });
    expect(sheet?.lines.map((l) => [l.name, l.displayQty, l.costQty, l.lineCost])).toEqual([
      ["Flour", "770", "770", "231"],
      ["Eggs", "1.4", "2", "120"],
    ]);
    expect(
      (await getTemporarySheet({ type: recipeId, version: versionId, cookies: "12", weight: "70" }))
        ?.totalDoughG,
    ).toBe("840");
  });

  it("returns null without a recipe or with invalid inputs", async () => {
    const { recipeId } = await planExample();
    for (const params of [
      { cookies: "12", weight: "70" },
      { type: randomUUID(), cookies: "12", weight: "70" },
      { type: recipeId, cookies: "1.5", weight: "70" },
      { type: recipeId, cookies: "12", weight: "0" },
      { type: recipeId },
    ]) {
      expect(await getTemporarySheet(params)).toBeNull();
    }
  });
});

describe("the temporary sheet with an expected oven time", () => {
  it("adds the oven at the current rate, and refuses bad minutes", async () => {
    await prisma.setting.upsert({
      where: { key: "oven_rate_lkr_per_hour" },
      create: { key: "oven_rate_lkr_per_hour", value: "150.0000", updatedById: admin.id },
      update: { value: "150.0000" },
    });
    const { recipeId } = await planExample();
    expect(
      await getTemporarySheet({ type: recipeId, cookies: "12", weight: "70", oven: "45" }),
    ).toMatchObject({ expectedOvenMinutes: 45, ovenCost: "112.5", costPerCookie: "38.625" });
    expect(await getTemporarySheet({ type: recipeId, cookies: "12", weight: "70" })).toMatchObject({
      expectedOvenMinutes: null,
      ovenCost: null,
      costPerCookie: "29.25",
    });
    expect(
      await getTemporarySheet({ type: recipeId, cookies: "12", weight: "70", oven: "1.5" }),
    ).toBeNull();
    expect((await getCalculatorData({ type: recipeId })).ovenRate).toBe("150.0000");
  });
});
