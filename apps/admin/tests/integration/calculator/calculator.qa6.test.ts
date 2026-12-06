// QA M6 (independent): the calculator against HARU_Admin_System_Plan.md §6 and ARCH §4.6, §4.8,
// §4.10, §5.2, §6.4, D-40, D-41. Expected numbers are computed by hand (see comments), never
// copied from the implementation.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/features/calculator/actions";
import {
  getCalculation,
  getCalculatorData,
  getTemporarySheet,
  listCalculations,
  sheetFromCalculation,
} from "@/features/calculator/queries";
import { saveCalculationSchema } from "@/features/calculator/schemas";
import { saveCalculation, setCalculationArchived } from "@/features/calculator/service";
import { createCookieType, setCookieTypeArchived } from "@/features/recipes/service";
import { formatLKR } from "@haru/domain/money";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin, signIn, useCookie } from "../../helpers/auth";
import { buy, makeIngredient, makeOption } from "../../helpers/inventory";
import { cookieTypeInput } from "../../helpers/recipes";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prisma = createTestPrisma();
let admin: { id: string; email: string };
let other: { id: string; email: string };
let flour: string;
let eggs: string;
let recipeId: string;
let versionId: string;

const OVEN_KEY = "oven_rate_lkr_per_hour";

function unwrap<T>(result: { ok: true; data: T } | { ok: false; code: string; message: string }) {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.data;
}

async function setOvenRate(value: string) {
  await prisma.setting.upsert({
    where: { key: OVEN_KEY },
    create: { key: OVEN_KEY, value, updatedById: admin.id },
    update: { value },
  });
}

/** Everything that the calculator must never touch (M6 acceptance: no stock change). */
async function stockState() {
  const [movements, ingredients, purchases] = await Promise.all([
    prisma.stockMovement.count(),
    prisma.ingredient.findMany({
      orderBy: { id: "asc" },
      select: { id: true, stockQty: true, avgUnitCost: true, updatedAt: true },
    }),
    prisma.ingredientPurchase.count(),
  ]);
  return {
    movements,
    purchases,
    ingredients: ingredients.map((row) => ({
      id: row.id,
      stockQty: row.stockQty.toFixed(4),
      avgUnitCost: row.avgUnitCost?.toFixed(8) ?? null,
      updatedAt: row.updatedAt.toISOString(),
    })),
  };
}

function input(overrides: Record<string, unknown> = {}) {
  return saveCalculationSchema.parse({
    idempotencyKey: randomUUID(),
    recipeVersionId: versionId,
    cookies: "12",
    cookieWeightG: "70",
    ...overrides,
  });
}

async function makeRecipe(lines: { ingredientId: string; qty: string; unit: "g" | "piece" }[]) {
  return unwrap(await createCookieType(cookieTypeInput(lines), admin.id));
}

beforeAll(async () => {
  admin = await newAdmin({ name: "QA6 Admin" });
  other = await newAdmin({ name: "QA6 Other" });
});
beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, recipe_calculations, cost_snapshots, ingredients, purchase_options, ingredient_purchases, stock_movements CASCADE`;
  await setOvenRate("150.0000");
  flour = await makeIngredient(admin.id, { name: "Flour", category: "FLOUR_GRAIN" });
  eggs = await makeIngredient(admin.id, {
    name: "Eggs",
    category: "EGG",
    baseUnit: "PIECE",
    gramsPerUnit: "50",
  });
  // Flour: 2000 g in stock at Rs. 600 → WAC 0.30/g. Eggs: no stock, Rs. 60 each from a pack price.
  await buy(admin.id, { ingredientId: flour, newPackSize: "2000", pricePerPack: "600" });
  await makeOption(admin.id, eggs, { packSize: "10", packUnit: "piece", latestPrice: "600" });
  // Plan example: 550 g flour + 1 egg (50 g) = 600 g base dough.
  const created = await makeRecipe([
    { ingredientId: flour, qty: "550", unit: "g" },
    { ingredientId: eggs, qty: "1", unit: "piece" },
  ]);
  recipeId = created.recipeId;
  versionId = created.versionId;
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("QA6: the calculator never changes stock", () => {
  it("leaves movements, purchases, stock_qty and WAC untouched across every calculator use", async () => {
    const before = await stockState();
    // Live (page data) and a temporary sheet, at G-02 and with a shortage (eggs: 0 in stock).
    const data = await getCalculatorData({ type: recipeId, version: versionId });
    expect(data.recipe?.lines.map((l) => l.stockQty)).toEqual(["2000", "0"]);
    await getTemporarySheet({
      type: recipeId,
      version: versionId,
      cookies: "1000",
      weight: "100",
      oven: "45",
    });
    // Save (with and without oven), replay, view, list, print, archive, restore, recalculate.
    const first = input({ expectedOvenMinutes: "45", name: "QA" });
    const { calculationId } = unwrap(await saveCalculation(first, admin.id));
    unwrap(await saveCalculation(first, admin.id));
    unwrap(await saveCalculation(input(), admin.id));
    const saved = await getCalculation(calculationId);
    if (!saved) throw new Error("not saved");
    sheetFromCalculation(saved);
    await listCalculations();
    await listCalculations({ archived: true });
    unwrap(await setCalculationArchived(calculationId, true));
    unwrap(await setCalculationArchived(calculationId, false));
    await getCalculatorData({ type: saved.recipeId, version: saved.recipeVersionId });
    expect(await stockState()).toEqual(before);
  });
});

describe("QA6: G-02/G-03/G-06 recomputed on the server", () => {
  it("G-02/G-03: 12 × 70 g → 840 g, factor 1.4, 1.4 eggs costed as 2 at Rs. 60 = Rs. 120", async () => {
    const { calculationId } = unwrap(await saveCalculation(input(), admin.id));
    const saved = await getCalculation(calculationId);
    // Hand: flour 550 × 840 / 600 = 770 g × 0.30 = 231; eggs ceil(1.4) = 2 × 60 = 120; Σ 351; /12 = 29.25.
    expect(saved).toMatchObject({
      totalDoughG: "840",
      factor: "1.4",
      ingredientCost: "351",
      costPerCookie: "29.25",
    });
    expect(saved?.lines.find((l) => l.ingredientId === eggs)).toMatchObject({
      displayQty: "1.4",
      costQty: "2",
      lineCost: "120",
    });
  });

  it("G-01: 12 × 50 g is the recipe itself: factor 1, one egg costed as one", async () => {
    const { calculationId } = unwrap(
      await saveCalculation(input({ cookieWeightG: "50" }), admin.id),
    );
    const saved = await getCalculation(calculationId);
    // Hand: 550 × 0.30 = 165 + 1 × 60 = 225; / 12 = 18.75.
    expect(saved).toMatchObject({ totalDoughG: "600", factor: "1", ingredientCost: "225" });
    expect(saved?.costPerCookie).toBe("18.75");
    expect(saved?.lines.find((l) => l.ingredientId === eggs)).toMatchObject({
      displayQty: "1",
      costQty: "1",
    });
  });

  it("G-06: an exact whole number of eggs is never rounded up to one more", async () => {
    // 3 eggs (150 g) + 750 g flour = 900 g; 1 × 300 g → exactly 1 egg.
    const a = await makeRecipe([
      { ingredientId: flour, qty: "750", unit: "g" },
      { ingredientId: eggs, qty: "3", unit: "piece" },
    ]);
    // 3 eggs + 450 g flour = 600 g; 10 × 120 g → exactly 6 eggs.
    const b = await makeRecipe([
      { ingredientId: flour, qty: "450", unit: "g" },
      { ingredientId: eggs, qty: "3", unit: "piece" },
    ]);
    // 7 eggs (350 g) + 350 g flour = 700 g; 3 × 100 g → 7 × 300 / 700 = 3 exactly.
    const c = await makeRecipe([
      { ingredientId: flour, qty: "350", unit: "g" },
      { ingredientId: eggs, qty: "7", unit: "piece" },
    ]);
    const egg = async (version: string, cookies: string, weight: string) => {
      const { calculationId } = unwrap(
        await saveCalculation(
          input({ recipeVersionId: version, cookies, cookieWeightG: weight }),
          admin.id,
        ),
      );
      const line = (await getCalculation(calculationId))?.lines.find(
        (l) => l.ingredientId === eggs,
      );
      return [line?.displayQty, line?.costQty];
    };
    expect(await egg(a.versionId, "1", "300")).toEqual(["1", "1"]);
    expect(await egg(b.versionId, "10", "120")).toEqual(["6", "6"]);
    expect(await egg(c.versionId, "3", "100")).toEqual(["3", "3"]);
  });
});

describe("QA6: a saved calculation keeps its numbers; recalculating shows new ones", () => {
  it("survives price and oven-rate changes, and the recalculated sheet uses the new ones", async () => {
    const { calculationId } = unwrap(
      await saveCalculation(input({ expectedOvenMinutes: "45" }), admin.id),
    );
    const rowBefore = await prisma.recipeCalculation.findUniqueOrThrow({
      where: { id: calculationId },
      include: { costSnapshots: { orderBy: { component: "asc" } } },
    });
    const viewBefore = await getCalculation(calculationId);
    // Hand: ingredients 351; oven 45/60 × 150 = 112.5; per cookie (351 + 112.5) / 12 = 38.625.
    expect(viewBefore).toMatchObject({
      ingredientCost: "351",
      ovenCost: "112.5",
      costPerCookie: "38.625",
    });

    // Flour: buy 2000 g at Rs. 1,400 → WAC (2000 × 0.30 + 1400) / 4000 = 0.50.
    await buy(admin.id, { ingredientId: flour, newPackSize: "2000", pricePerPack: "1400" });
    // Eggs: a cheaper option, Rs. 10 each → estimate min(60, 10) = 10.
    await makeOption(admin.id, eggs, { packSize: "1", packUnit: "piece", latestPrice: "10" });
    await setOvenRate("300.0000");

    expect(
      await prisma.recipeCalculation.findUniqueOrThrow({
        where: { id: calculationId },
        include: { costSnapshots: { orderBy: { component: "asc" } } },
      }),
    ).toEqual(rowBefore);
    expect(await getCalculation(calculationId)).toEqual(viewBefore);

    // Recalculate = the same inputs at today's prices. Hand: 770 × 0.50 = 385 + 2 × 10 = 20 →
    // 405; oven 45/60 × 300 = 225; per cookie (405 + 225) / 12 = 52.5.
    const recalculated = await getTemporarySheet({
      type: viewBefore?.recipeId,
      version: viewBefore?.recipeVersionId,
      cookies: String(viewBefore?.cookies),
      weight: viewBefore?.cookieWeightG,
      oven: String(viewBefore?.expectedOvenMinutes),
    });
    expect(recalculated).toMatchObject({
      ingredientCost: "405",
      ovenCost: "225",
      costPerCookie: "52.5",
    });
    expect(await prisma.recipeCalculation.count()).toBe(1);
  });
});

describe("QA6: the same inputs show the same money everywhere", () => {
  it("live/temporary sheet and the saved view agree to the cent (half-cent ingredient cost)", async () => {
    // Hand: WAC = 1000.99 / 2000 = 0.500495 /g. Recipe 600 g of it; 1 cookie × 10 g → 10 g.
    // Ingredient cost = 10 × 0.500495 = 5.00495 → Rs. 5.00 (2 dp, half-up). Rounding first to
    // 4 dp (5.0050) and then to 2 dp would show Rs. 5.01.
    const butter = await makeIngredient(admin.id, { name: "Butter QA6" });
    await buy(admin.id, { ingredientId: butter, newPackSize: "2000", pricePerPack: "1000.99" });
    const recipe = await makeRecipe([{ ingredientId: butter, qty: "600", unit: "g" }]);
    const params = { type: recipe.recipeId, version: recipe.versionId, cookies: "1", weight: "10" };

    const temporary = await getTemporarySheet(params);
    const { calculationId } = unwrap(
      await saveCalculation(
        input({ recipeVersionId: recipe.versionId, cookies: "1", cookieWeightG: "10" }),
        admin.id,
      ),
    );
    const saved = await getCalculation(calculationId);
    if (!temporary || !saved) throw new Error("missing");

    expect(formatLKR(temporary.ingredientCost)).toBe("Rs. 5.00");
    expect({
      ingredientCost: formatLKR(saved.ingredientCost),
      costPerCookie: formatLKR(saved.costPerCookie),
    }).toEqual({
      ingredientCost: formatLKR(temporary.ingredientCost),
      costPerCookie: formatLKR(temporary.costPerCookie),
    });
  });
});

describe("QA6: idempotency (ARCH §6.4)", () => {
  it("five parallel submits of one form save exactly one calculation with one set of snapshots", async () => {
    const form = input({ expectedOvenMinutes: "30", name: "Parallel" });
    const results = await Promise.all(
      Array.from({ length: 5 }, () => saveCalculation(form, admin.id)),
    );
    const ids = results.map((r) => unwrap(r).calculationId);
    expect(new Set(ids).size).toBe(1);
    expect(await prisma.recipeCalculation.count()).toBe(1);
    expect(await prisma.costSnapshot.count()).toBe(2);
  });

  it("replays an equal weight written differently, refuses a different name or oven time", async () => {
    const form = input({ cookieWeightG: "70", name: "Same" });
    const { calculationId } = unwrap(await saveCalculation(form, admin.id));
    // "70.0" parses to the same weight: the same form.
    expect(
      unwrap(
        await saveCalculation(
          {
            ...input({ cookieWeightG: "70.0", name: "Same" }),
            idempotencyKey: form.idempotencyKey,
          },
          admin.id,
        ),
      ),
    ).toEqual({ calculationId });
    for (const changed of [
      { ...form, name: "Other" },
      { ...form, name: null },
      { ...form, expectedOvenMinutes: 0 },
      { ...form, recipeVersionId: randomUUID() },
    ]) {
      expect(await saveCalculation(changed, admin.id)).toMatchObject({
        ok: false,
        code: "FORM_REUSED",
      });
    }
    expect(await prisma.recipeCalculation.count()).toBe(1);
  });

  it("saves under the session's admin, whatever the client sends", async () => {
    useCookie(await signIn(admin.email));
    const result = await actions.saveCalculation({
      idempotencyKey: randomUUID(),
      recipeVersionId: versionId,
      cookies: "12",
      cookieWeightG: "70",
      createdById: other.id,
      archivedAt: new Date().toISOString(),
      ingredientCost: "0",
      costPerCookie: "0",
      totalDoughG: "1",
      factor: "100",
      lines: [],
      costSnapshots: [{ kind: "ACTUAL", component: "OTHER", amount: "999" }],
    });
    useCookie(null);
    const { calculationId } = unwrap(result);
    const row = await prisma.recipeCalculation.findUniqueOrThrow({
      where: { id: calculationId },
      include: { costSnapshots: true },
    });
    expect({
      createdById: row.createdById,
      archivedAt: row.archivedAt,
      ingredientCost: row.ingredientCost.toString(),
      totalDoughG: row.totalDoughG.toString(),
      factor: row.factor.toString(),
      lines: (row.lines as unknown[]).length,
      snapshots: row.costSnapshots.map((s) => `${s.kind}/${s.component}`),
    }).toEqual({
      createdById: admin.id,
      archivedAt: null,
      ingredientCost: "351",
      totalDoughG: "840",
      factor: "1.4",
      lines: 2,
      snapshots: ["ESTIMATED/INGREDIENT"],
    });
  });
});

describe("QA6: archived and unknown cookie types", () => {
  it("refuses to save for an archived cookie type, and the calculator offers nothing for it", async () => {
    unwrap(await setCookieTypeArchived(recipeId, true));
    expect(await saveCalculation(input(), admin.id)).toMatchObject({
      ok: false,
      code: "ARCHIVED",
    });
    const data = await getCalculatorData({ type: recipeId, version: versionId });
    expect(data.recipe).toBeNull();
    expect(data.cookieTypes.map((t) => t.id)).not.toContain(recipeId);
    expect(
      await getTemporarySheet({ type: recipeId, version: versionId, cookies: "12", weight: "70" }),
    ).toBeNull();
  });

  it("never uses a version from another cookie type, even when the URL asks for it", async () => {
    const otherRecipe = await makeRecipe([{ ingredientId: flour, qty: "100", unit: "g" }]);
    const sheet = await getTemporarySheet({
      type: recipeId,
      version: otherRecipe.versionId,
      cookies: "12",
      weight: "70",
    });
    // Falls back to this type's current version (the plan example), not the other recipe.
    expect(sheet?.lines.map((l) => l.ingredientId)).toEqual([flour, eggs]);
    expect(sheet?.ingredientCost).toBe("351");
  });

  it("archiving an unknown calculation is NOT_FOUND and writes nothing", async () => {
    expect(await setCalculationArchived(randomUUID(), true)).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    });
  });
});

describe("QA6: extreme but valid inputs", () => {
  it("returns a result (or a clear error) at the largest allowed size, instead of throwing", async () => {
    // Saffron-like ingredient at Rs. 30/g. Hand: 600 g recipe, 100,000 × 10,000 g = 1e9 g of dough
    // → 1e9 g × 30 = Rs. 30,000,000,000, beyond decimal(14,4) (max 9,999,999,999.9999).
    const saffron = await makeIngredient(admin.id, { name: "Saffron QA6" });
    await buy(admin.id, { ingredientId: saffron, newPackSize: "1000", pricePerPack: "30000" });
    const recipe = await makeRecipe([{ ingredientId: saffron, qty: "600", unit: "g" }]);
    const result = await saveCalculation(
      input({ recipeVersionId: recipe.versionId, cookies: "100000", cookieWeightG: "10000" }),
      admin.id,
    ).then(
      (value) => value,
      (error: unknown) => ({ thrown: String(error).slice(0, 200) }),
    );
    expect(result).not.toHaveProperty("thrown");
  });
});

describe("QA6: database guards (D-40)", () => {
  it("can't add a cost snapshot to a saved calculation in the same transaction as archiving it", async () => {
    const { calculationId } = unwrap(await saveCalculation(input(), admin.id));
    const attempt = prisma.$transaction([
      prisma.$executeRaw`UPDATE recipe_calculations SET archived_at = archived_at WHERE id = ${calculationId}`,
      prisma.$executeRaw`INSERT INTO cost_snapshots (id, kind, component, amount, recipe_calculation_id)
        VALUES (${randomUUID()}, 'ESTIMATED', 'OTHER', 999, ${calculationId})`,
    ]);
    await expect(attempt).rejects.toThrow(/already saved/);
    expect(await prisma.costSnapshot.count({ where: { recipeCalculationId: calculationId } })).toBe(
      1,
    );
  });

  it("refuses edits to any column but archived_at, including created_at and the form key", async () => {
    const { calculationId } = unwrap(await saveCalculation(input(), admin.id));
    for (const change of [
      prisma.$executeRaw`UPDATE recipe_calculations SET created_at = now() - interval '1 day' WHERE id = ${calculationId}`,
      prisma.$executeRaw`UPDATE recipe_calculations SET idempotency_key = ${randomUUID()} WHERE id = ${calculationId}`,
      prisma.$executeRaw`UPDATE recipe_calculations SET created_by_id = ${other.id} WHERE id = ${calculationId}`,
      prisma.$executeRaw`UPDATE recipe_calculations SET lines = '[]'::jsonb WHERE id = ${calculationId}`,
    ]) {
      await expect(change).rejects.toThrow(/immutable/);
    }
  });

  it("refuses a calculation whose total dough isn't cookies × weight", async () => {
    await expect(
      prisma.recipeCalculation.create({
        data: {
          recipeVersionId: versionId,
          cookies: 12,
          cookieWeightG: "70",
          totalDoughG: "841",
          factor: "1.4",
          lines: [],
          ingredientCost: "0",
          costPerCookie: "0",
          idempotencyKey: randomUUID(),
          createdById: admin.id,
        },
      }),
    ).rejects.toThrow(/recipe_calculations_amounts_check/);
  });
});
