// M6 task T6.4: saved calculations: the list, the view (exactly as saved, D-40) and archiving.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/features/calculator/actions";
import {
  getCalculation,
  listCalculations,
  sheetFromCalculation,
} from "@/features/calculator/queries";
import { saveCalculationSchema } from "@/features/calculator/schemas";
import { saveCalculation, setCalculationArchived } from "@/features/calculator/service";
import {
  createCookieType,
  saveRecipeVersion,
  setRecipeVersionArchived,
} from "@/features/recipes/service";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin, redirectTarget, signIn, useCookie } from "../../helpers/auth";
import { buy, makeIngredient, makeOption } from "../../helpers/inventory";
import { cookieTypeInput, versionInput } from "../../helpers/recipes";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prisma = createTestPrisma();
let admin: { id: string; email: string };
let flour: string;
let eggs: string;
let sugar: string;
let recipeId: string;
let versionId: string;

beforeAll(async () => {
  admin = await newAdmin({ name: "Calculation Viewer" });
});
beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, recipe_calculations, cost_snapshots, ingredients, purchase_options, ingredient_purchases, stock_movements CASCADE`;
  flour = await makeIngredient(admin.id, { name: "Flour", category: "FLOUR_GRAIN" });
  eggs = await makeIngredient(admin.id, {
    name: "Eggs",
    category: "EGG",
    baseUnit: "PIECE",
    gramsPerUnit: "50",
  });
  sugar = await makeIngredient(admin.id, { name: "Sugar" });
  await buy(admin.id, { ingredientId: flour, newPackSize: "2000", pricePerPack: "600" });
  await makeOption(admin.id, eggs, { packSize: "10", packUnit: "piece", latestPrice: "600" });
  const created = unwrap(
    await createCookieType(
      cookieTypeInput(
        [
          { ingredientId: flour, qty: "550", unit: "g" },
          { ingredientId: eggs, qty: "1", unit: "piece" },
        ],
        { name: "Plan Example" },
      ),
      admin.id,
    ),
  );
  recipeId = created.recipeId;
  versionId = created.versionId;
});
afterAll(async () => {
  await prisma.$disconnect();
});

function unwrap<T>(result: { ok: true; data: T } | { ok: false; code: string; message: string }) {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.data;
}

async function save(overrides: Record<string, unknown> = {}) {
  const input = saveCalculationSchema.parse({
    idempotencyKey: randomUUID(),
    recipeVersionId: versionId,
    cookies: "12",
    cookieWeightG: "70",
    ...overrides,
  });
  return unwrap(await saveCalculation(input, admin.id)).calculationId;
}

describe("getCalculation", () => {
  it("shows G-02/G-03 exactly as saved, even after prices change", async () => {
    const id = await save({ name: "Saturday market" });
    const before = await getCalculation(id);
    expect(before).toMatchObject({
      id,
      name: "Saturday market",
      recipeId,
      recipeName: "Plan Example",
      recipeVersionId: versionId,
      versionNumber: 1,
      versionArchived: false,
      cookies: 12,
      cookieWeightG: "70",
      totalDoughG: "840",
      factor: "1.4",
      expectedOvenMinutes: null,
      ingredientCost: "351",
      costPerCookie: "29.25",
      complete: true,
      archived: false,
      createdByName: "Calculation Viewer",
    });
    expect(before?.lines.map((l) => [l.name, l.displayQty, l.costQty, l.lineCost])).toEqual([
      ["Flour", "770", "770", "231"],
      ["Eggs", "1.4", "2", "120"],
    ]);
    // Prices change: flour now Rs. 0.50/g (new WAC), eggs Rs. 10 from a cheaper pack.
    await buy(admin.id, { ingredientId: flour, newPackSize: "2000", pricePerPack: "1400" });
    await makeOption(admin.id, eggs, { packSize: "1", packUnit: "piece", latestPrice: "10" });
    expect(await getCalculation(id)).toEqual(before);
  });

  it("flags an incomplete calculation and an archived version", async () => {
    const v2 = unwrap(
      await saveRecipeVersion(
        versionInput(recipeId, versionId, [
          { ingredientId: flour, qty: "500", unit: "g" },
          { ingredientId: sugar, qty: "100", unit: "g" },
        ]),
        admin.id,
      ),
    );
    const id = await save({ recipeVersionId: v2.versionId });
    const v1Calc = await save();
    unwrap(await setRecipeVersionArchived(versionId, true));
    expect(await getCalculation(id)).toMatchObject({ complete: false, versionArchived: false });
    expect(await getCalculation(v1Calc)).toMatchObject({ complete: true, versionArchived: true });
  });

  it("returns null for an unknown calculation", async () => {
    expect(await getCalculation(randomUUID())).toBeNull();
  });
});

describe("listCalculations and archiving", () => {
  it("lists newest first, hides archived ones unless asked, and keeps the first archive time", async () => {
    const first = await save({ name: "First" });
    const second = await save({ cookies: "24", cookieWeightG: "50" });
    expect((await listCalculations()).map((row) => [row.id, row.name, row.cookies])).toEqual([
      [second, null, 24],
      [first, "First", 12],
    ]);
    expect((await listCalculations())[1]).toMatchObject({
      recipeName: "Plan Example",
      versionNumber: 1,
      cookieWeightG: "70",
      costPerCookie: "29.25",
      complete: true,
      archived: false,
    });

    expect(await setCalculationArchived(first, true)).toEqual({
      ok: true,
      data: { calculationId: first },
    });
    const archivedAt = (await prisma.recipeCalculation.findUniqueOrThrow({ where: { id: first } }))
      .archivedAt;
    unwrap(await setCalculationArchived(first, true));
    expect(
      (await prisma.recipeCalculation.findUniqueOrThrow({ where: { id: first } })).archivedAt,
    ).toEqual(archivedAt);
    expect((await listCalculations()).map((row) => row.id)).toEqual([second]);
    expect(
      (await listCalculations({ archived: true })).map((row) => [row.id, row.archived]),
    ).toEqual([
      [second, false],
      [first, true],
    ]);
    unwrap(await setCalculationArchived(first, false));
    expect(await listCalculations()).toHaveLength(2);
    expect(await setCalculationArchived(randomUUID(), true)).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    });
  });

  it("archives through the action, which needs a session and a valid id", async () => {
    const id = await save();
    useCookie(await signIn(admin.email));
    expect(await actions.archiveCalculation({ calculationId: id, archived: true })).toEqual({
      ok: true,
      data: { calculationId: id },
    });
    expect(
      await actions.archiveCalculation({ calculationId: "nope", archived: true }),
    ).toMatchObject({ ok: false, code: "VALIDATION" });
    useCookie(null);
    const error = await actions.archiveCalculation({ calculationId: id, archived: false }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(redirectTarget(error)).toBe("/login");
    expect((await getCalculation(id))?.archived).toBe(true);
  });
});

describe("sheetFromCalculation", () => {
  it("prints the snapshot as saved, with its name and date", async () => {
    const id = await save({ name: "Saturday market" });
    const calculation = await getCalculation(id);
    if (!calculation) throw new Error("not saved");
    expect(sheetFromCalculation(calculation)).toMatchObject({
      title: "Saturday market",
      recipeName: "Plan Example",
      cookies: 12,
      cookieWeightG: "70",
      totalDoughG: "840",
      ingredientCost: "351",
      costPerCookie: "29.25",
      savedAt: calculation.createdAt,
    });
  });
});

describe("an expected oven time in the view and the sheet", () => {
  it("shows the oven component as saved", async () => {
    await prisma.setting.upsert({
      where: { key: "oven_rate_lkr_per_hour" },
      create: { key: "oven_rate_lkr_per_hour", value: "150.0000", updatedById: admin.id },
      update: { value: "150.0000" },
    });
    const id = await save({ expectedOvenMinutes: "45" });
    const calculation = await getCalculation(id);
    expect(calculation).toMatchObject({
      expectedOvenMinutes: 45,
      ovenCost: "112.5",
      costPerCookie: "38.625",
    });
    // A later rate change doesn't touch it.
    await prisma.setting.update({
      where: { key: "oven_rate_lkr_per_hour" },
      data: { value: "300.0000" },
    });
    expect(await getCalculation(id)).toEqual(calculation);
    if (!calculation) throw new Error("not saved");
    expect(sheetFromCalculation(calculation)).toMatchObject({
      expectedOvenMinutes: 45,
      ovenCost: "112.5",
    });
    expect((await getCalculation(await save()))?.ovenCost).toBeNull();
  });
});
