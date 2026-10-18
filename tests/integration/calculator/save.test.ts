// M6 task T6.3: saving a calculation (ARCH §4.8, §4.10, D-40). The server recomputes from the
// inputs (tampered totals ignored), snapshots the result, and never writes a stock movement.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/features/calculator/actions";
import { saveCalculationSchema } from "@/features/calculator/schemas";
import { saveCalculation } from "@/features/calculator/service";
import {
  createCookieType,
  saveRecipeVersion,
  setCookieTypeArchived,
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
let recipeId: string;
let versionId: string;

beforeAll(async () => {
  admin = await newAdmin({ name: "Calculation Saver" });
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
  // Flour Rs. 0.30/g from stock (WAC); eggs Rs. 60 each from a pack price only.
  await buy(admin.id, { ingredientId: flour, newPackSize: "2000", pricePerPack: "600" });
  await makeOption(admin.id, eggs, { packSize: "10", packUnit: "piece", latestPrice: "600" });
  // The plan's example: base dough 600 g = 550 g flour + 1 egg (50 g).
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

/** G-02/G-03: 12 cookies × 70 g. */
function input(overrides: Record<string, unknown> = {}) {
  return saveCalculationSchema.parse({
    idempotencyKey: randomUUID(),
    recipeVersionId: versionId,
    cookies: "12",
    cookieWeightG: "70",
    ...overrides,
  });
}

function stored(calculationId: string) {
  return prisma.recipeCalculation.findUniqueOrThrow({
    where: { id: calculationId },
    include: { costSnapshots: true },
  });
}

describe("saveCalculation", () => {
  it("recomputes G-02/G-03 on the server and snapshots it", async () => {
    const { calculationId } = unwrap(
      await saveCalculation(input({ name: " Saturday  market " }), admin.id),
    );
    const row = await stored(calculationId);
    expect({
      name: row.name,
      cookies: row.cookies,
      cookieWeightG: row.cookieWeightG.toString(),
      totalDoughG: row.totalDoughG.toString(),
      factor: row.factor.toString(),
      // 770 g flour × 0.30 = 231 + 2 eggs × 60 = 120 → 351; / 12 = 29.25
      ingredientCost: row.ingredientCost.toString(),
      costPerCookie: row.costPerCookie.toString(),
      createdById: row.createdById,
    }).toEqual({
      name: "Saturday market",
      cookies: 12,
      cookieWeightG: "70",
      totalDoughG: "840",
      factor: "1.4",
      ingredientCost: "351",
      costPerCookie: "29.25",
      createdById: admin.id,
    });
    expect(row.lines).toEqual([
      {
        ingredientId: flour,
        name: "Flour",
        unit: "G",
        recipeQty: "550",
        displayQty: "770",
        costQty: "770",
        unitCost: "0.3",
        costSource: "WAC",
        lineCost: "231",
      },
      {
        ingredientId: eggs,
        name: "Eggs",
        unit: "PIECE",
        recipeQty: "1",
        displayQty: "1.4",
        costQty: "2",
        unitCost: "60",
        costSource: "LATEST_PRICE",
        lineCost: "120",
      },
    ]);
    expect(row.costSnapshots).toMatchObject([
      {
        kind: "ESTIMATED",
        component: "INGREDIENT",
        meta: { complete: true },
      },
    ]);
    expect(row.costSnapshots[0]?.amount.toString()).toBe("351");
    expect(row.costSnapshots[0]?.perCookie?.toString()).toBe("29.25");
  });

  it("records an unpriced line as incomplete", async () => {
    const sugar = await makeIngredient(admin.id, { name: "Sugar" });
    const v2 = unwrap(
      await saveRecipeVersion(
        versionInput(recipeId, versionId, [
          { ingredientId: flour, qty: "500", unit: "g" },
          { ingredientId: sugar, qty: "100", unit: "g" },
        ]),
        admin.id,
      ),
    );
    const { calculationId } = unwrap(
      await saveCalculation(
        input({ recipeVersionId: v2.versionId, cookieWeightG: "50" }),
        admin.id,
      ),
    );
    const row = await stored(calculationId);
    expect(row.ingredientCost.toString()).toBe("150");
    expect((row.lines as { lineCost: string | null }[]).map((l) => l.lineCost)).toEqual([
      "150",
      null,
    ]);
    expect(row.costSnapshots[0]?.meta).toEqual({ complete: false });
  });

  it("keeps its numbers after prices change", async () => {
    const { calculationId } = unwrap(await saveCalculation(input(), admin.id));
    const before = await stored(calculationId);
    await buy(admin.id, { ingredientId: flour, newPackSize: "2000", pricePerPack: "1400" });
    await makeOption(admin.id, eggs, { packSize: "1", packUnit: "piece", latestPrice: "10" });
    expect(await stored(calculationId)).toEqual(before);
  });

  it("returns the first save for a repeated form key, and refuses it for other inputs", async () => {
    const first = input();
    const saved = unwrap(await saveCalculation(first, admin.id));
    expect(await saveCalculation(first, admin.id)).toEqual({ ok: true, data: saved });
    // Concurrent double submit: one row.
    const twice = input();
    const results = await Promise.all([
      saveCalculation(twice, admin.id),
      saveCalculation(twice, admin.id),
    ]);
    expect(results.map((r) => r.ok)).toEqual([true, true]);
    expect(await prisma.recipeCalculation.count()).toBe(2);

    expect(await saveCalculation({ ...first, cookies: 24 }, admin.id)).toMatchObject({
      ok: false,
      code: "FORM_REUSED",
    });
  });

  it("refuses archived and unknown versions", async () => {
    expect(await saveCalculation(input({ recipeVersionId: randomUUID() }), admin.id)).toMatchObject(
      {
        ok: false,
        code: "NOT_FOUND",
      },
    );
    const v2 = unwrap(
      await saveRecipeVersion(
        versionInput(recipeId, versionId, [{ ingredientId: flour, qty: "600", unit: "g" }]),
        admin.id,
      ),
    );
    unwrap(await setRecipeVersionArchived(versionId, true));
    expect(await saveCalculation(input(), admin.id)).toMatchObject({ ok: false, code: "ARCHIVED" });
    unwrap(await setCookieTypeArchived(recipeId, true));
    expect(await saveCalculation(input({ recipeVersionId: v2.versionId }), admin.id)).toMatchObject(
      { ok: false, code: "ARCHIVED" },
    );
    expect(await prisma.recipeCalculation.count()).toBe(0);
  });

  it("never writes a stock movement", async () => {
    const before = await prisma.stockMovement.count();
    const stock = await prisma.ingredient.findMany({ select: { id: true, stockQty: true } });
    unwrap(await saveCalculation(input({ cookies: "1000" }), admin.id));
    expect(await prisma.stockMovement.count()).toBe(before);
    expect(await prisma.ingredient.findMany({ select: { id: true, stockQty: true } })).toEqual(
      stock,
    );
  });
});

describe("saveCalculation action", () => {
  it("ignores totals sent by the client", async () => {
    useCookie(await signIn(admin.email));
    const result = await actions.saveCalculation({
      idempotencyKey: randomUUID(),
      recipeVersionId: versionId,
      cookies: "12",
      cookieWeightG: "70",
      totalDoughG: "1",
      factor: "99",
      ingredientCost: "0.01",
      costPerCookie: "0",
      lines: [{ ingredientId: flour, costQty: "1", lineCost: "0" }],
    });
    const row = await stored(unwrap(result).calculationId);
    expect(row.totalDoughG.toString()).toBe("840");
    expect(row.factor.toString()).toBe("1.4");
    expect(row.ingredientCost.toString()).toBe("351");
    expect((row.lines as unknown[]).length).toBe(2);
  });

  it("returns field errors and refuses calls without a session", async () => {
    useCookie(await signIn(admin.email));
    expect(
      await actions.saveCalculation({
        idempotencyKey: randomUUID(),
        recipeVersionId: versionId,
        cookies: "1.5",
        cookieWeightG: "0",
        name: "x".repeat(101),
      }),
    ).toMatchObject({
      ok: false,
      code: "VALIDATION",
      fieldErrors: {
        cookies: expect.any(Array),
        cookieWeightG: expect.any(Array),
        name: expect.any(Array),
      },
    });
    useCookie(null);
    const error = await actions
      .saveCalculation({
        idempotencyKey: randomUUID(),
        recipeVersionId: versionId,
        cookies: "12",
        cookieWeightG: "70",
      })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(redirectTarget(error)).toBe("/login");
    expect(await prisma.recipeCalculation.count()).toBe(0);
  });
});

describe("saveCalculation with an expected oven time (§4.10, D-41)", () => {
  beforeEach(async () => {
    await prisma.setting.upsert({
      where: { key: "oven_rate_lkr_per_hour" },
      create: { key: "oven_rate_lkr_per_hour", value: "150.0000", updatedById: admin.id },
      update: { value: "150.0000" },
    });
  });

  it("adds G-09's oven share as its own component and to the cost per cookie", async () => {
    const { calculationId } = unwrap(
      await saveCalculation(input({ expectedOvenMinutes: "45" }), admin.id),
    );
    const row = await stored(calculationId);
    expect([
      row.expectedOvenMinutes,
      row.ingredientCost.toString(),
      // (351 + 45 / 60 × 150 = 112.5) / 12 = 38.625
      row.costPerCookie.toString(),
    ]).toEqual([45, "351", "38.625"]);
    const byComponent = Object.fromEntries(
      row.costSnapshots.map((snap) => [
        snap.component,
        [snap.kind, snap.amount.toString(), snap.perCookie?.toString(), snap.meta],
      ]),
    );
    expect(byComponent).toEqual({
      INGREDIENT: ["ESTIMATED", "351", "29.25", { complete: true }],
      OVEN: ["ESTIMATED", "112.5", "9.375", { minutes: 45, ovenRate: "150" }],
    });
  });

  it("records 0 minutes as a zero oven cost, and leaves the oven out when empty", async () => {
    const zero = unwrap(await saveCalculation(input({ expectedOvenMinutes: "0" }), admin.id));
    const zeroRow = await stored(zero.calculationId);
    expect(zeroRow.costSnapshots.find((s) => s.component === "OVEN")?.amount.toString()).toBe("0");
    expect(zeroRow.costPerCookie.toString()).toBe("29.25");
    const none = unwrap(await saveCalculation(input({ expectedOvenMinutes: "" }), admin.id));
    const noneRow = await stored(none.calculationId);
    expect(noneRow.expectedOvenMinutes).toBeNull();
    expect(noneRow.costSnapshots.map((s) => s.component)).toEqual(["INGREDIENT"]);
  });

  it("refuses a form key reused with other oven minutes", async () => {
    const first = input({ expectedOvenMinutes: "45" });
    unwrap(await saveCalculation(first, admin.id));
    expect(await saveCalculation({ ...first, expectedOvenMinutes: 60 }, admin.id)).toMatchObject({
      ok: false,
      code: "FORM_REUSED",
    });
  });
});
