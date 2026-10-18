// M6 task T6.2: the database guards for saved calculations and cost snapshots (ARCH §4.8,
// §4.10, §4.11, §5.2, §5.4). Rows are written straight through Prisma, or raw SQL where a
// trigger's message matters (Prisma reports trigger errors without it), so each constraint is
// tested on its own, without the service that later sits in front of it.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin } from "../../helpers/auth";
import { makeIngredient } from "../../helpers/inventory";

const prisma = createTestPrisma();
let admin: { id: string };
let versionId: string;

beforeAll(async () => {
  admin = await newAdmin({ name: "Calculation Keeper" });
});
beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, recipe_calculations, cost_snapshots, ingredients, purchase_options, ingredient_purchases, stock_movements CASCADE`;
  const flour = await makeIngredient(admin.id, { name: "Flour", category: "FLOUR_GRAIN" });
  const recipe = await prisma.recipe.create({
    data: { name: "Plan Example", nameKey: "", createdById: admin.id },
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
      lines: { create: [{ ingredientId: flour, qty: "600", sortOrder: 0 }] },
    },
  });
  versionId = version.id;
});
afterAll(async () => {
  await prisma.$disconnect();
});

/** G-02: 12 × 70 g = 840 g, factor 1.4. */
function calculationData(
  overrides: Partial<Prisma.RecipeCalculationUncheckedCreateInput> = {},
): Prisma.RecipeCalculationUncheckedCreateInput {
  return {
    recipeVersionId: versionId,
    cookies: 12,
    cookieWeightG: "70",
    totalDoughG: "840",
    factor: "1.4",
    lines: [],
    ingredientCost: "252",
    costPerCookie: "21",
    idempotencyKey: randomUUID(),
    createdById: admin.id,
    ...overrides,
  };
}

const ingredientSnapshot = {
  kind: "ESTIMATED",
  component: "INGREDIENT",
  amount: "252",
  perCookie: "21",
} as const;

/** A calculation saved together with its ingredient snapshot, in one statement. */
function saveCalculation(overrides: Partial<Prisma.RecipeCalculationUncheckedCreateInput> = {}) {
  return prisma.recipeCalculation.create({
    data: { ...calculationData(overrides), costSnapshots: { create: [ingredientSnapshot] } },
  });
}

describe("recipe_calculations", () => {
  it("saves a calculation with its snapshot", async () => {
    const saved = await saveCalculation({ name: "Weekend order" });
    const row = await prisma.recipeCalculation.findUniqueOrThrow({
      where: { id: saved.id },
      include: { costSnapshots: true },
    });
    expect(row.totalDoughG.toString()).toBe("840");
    expect(row.factor.toString()).toBe("1.4");
    expect(row.costSnapshots).toMatchObject([
      { kind: "ESTIMATED", component: "INGREDIENT", recipeCalculationId: saved.id },
    ]);
  });

  it.each([
    ["no cookies", { cookies: 0, totalDoughG: "0" }],
    ["too many cookies", { cookies: 100001, totalDoughG: "7000070" }],
    ["a weight of 0", { cookieWeightG: "0", totalDoughG: "0" }],
    ["a total that isn't cookies × weight", { totalDoughG: "841" }],
    ["a factor of 0", { factor: "0" }],
    ["negative oven minutes", { expectedOvenMinutes: -1 }],
    ["a negative cost", { ingredientCost: "-1" }],
    ["a negative cost per cookie", { costPerCookie: "-0.0001" }],
    ["lines that aren't an array", { lines: { flour: "840" } }],
  ])("rejects %s", async (_, overrides) => {
    await expect(
      prisma.recipeCalculation.create({ data: calculationData(overrides) }),
    ).rejects.toThrow(/recipe_calculations_amounts_check/);
  });

  it("rejects names that are blank, padded or longer than 100 characters", async () => {
    for (const name of ["", "  ", " Padded", "x".repeat(101)]) {
      await expect(
        prisma.recipeCalculation.create({ data: calculationData({ name }) }),
      ).rejects.toThrow(/recipe_calculations_name_check/);
    }
  });

  it("refuses a second calculation with the same form key", async () => {
    const key = randomUUID();
    await saveCalculation({ idempotencyKey: key });
    await expect(saveCalculation({ idempotencyKey: key })).rejects.toThrow(/idempotency_key/);
  });

  it("keeps its numbers: only archived_at may change, and it is never deleted", async () => {
    const { id } = await saveCalculation();
    for (const change of [
      prisma.$executeRaw`UPDATE recipe_calculations SET cookies = 24, total_dough_g = 1680 WHERE id = ${id}`,
      prisma.$executeRaw`UPDATE recipe_calculations SET lines = '[{"qty":"1"}]' WHERE id = ${id}`,
      prisma.$executeRaw`UPDATE recipe_calculations SET name = 'Renamed' WHERE id = ${id}`,
      prisma.$executeRaw`DELETE FROM recipe_calculations WHERE id = ${id}`,
    ]) {
      await expect(change).rejects.toThrow(/recipe_calculations is immutable/);
    }
    await prisma.recipeCalculation.update({ where: { id }, data: { archivedAt: new Date() } });
    await prisma.recipeCalculation.update({ where: { id }, data: { archivedAt: null } });
    expect((await prisma.recipeCalculation.findUniqueOrThrow({ where: { id } })).cookies).toBe(12);
  });

  it("keeps the recipe version it used", async () => {
    await saveCalculation();
    await expect(
      prisma.$executeRaw`DELETE FROM recipe_versions WHERE id = ${versionId}`,
    ).rejects.toThrow(/immutable|foreign key/);
  });
});

describe("cost_snapshots", () => {
  it("is append-only", async () => {
    const { id } = await saveCalculation();
    for (const change of [
      prisma.$executeRaw`UPDATE cost_snapshots SET amount = 1 WHERE recipe_calculation_id = ${id}`,
      prisma.$executeRaw`DELETE FROM cost_snapshots WHERE recipe_calculation_id = ${id}`,
    ]) {
      await expect(change).rejects.toThrow(/cost_snapshots is append-only/);
    }
  });

  it("can't be added to a calculation after it was saved", async () => {
    const { id } = await saveCalculation();
    await expect(
      prisma.$executeRaw`INSERT INTO cost_snapshots (id, kind, component, amount, recipe_calculation_id)
        VALUES (${randomUUID()}, 'ESTIMATED', 'OVEN', 10, ${id})`,
    ).rejects.toThrow(/is already saved: its costs can't change/);
  });

  it("allows one row per kind and component", async () => {
    await expect(
      prisma.recipeCalculation.create({
        data: {
          ...calculationData(),
          costSnapshots: { create: [ingredientSnapshot, { ...ingredientSnapshot, amount: "1" }] },
        },
      }),
    ).rejects.toThrow(/recipe_calculation_id_kind_component/);
    const both = await prisma.recipeCalculation.create({
      data: {
        ...calculationData(),
        costSnapshots: {
          create: [ingredientSnapshot, { kind: "ESTIMATED", component: "OVEN", amount: "112.5" }],
        },
      },
      include: { costSnapshots: true },
    });
    expect(both.costSnapshots).toHaveLength(2);
  });

  it("needs exactly one parent and non-negative amounts", async () => {
    await expect(
      prisma.costSnapshot.create({
        data: { kind: "ESTIMATED", component: "INGREDIENT", amount: "1" },
      }),
    ).rejects.toThrow(/cost_snapshots_one_parent_check/);
    await expect(
      prisma.recipeCalculation.create({
        data: {
          ...calculationData(),
          costSnapshots: { create: [{ ...ingredientSnapshot, amount: "-1" }] },
        },
      }),
    ).rejects.toThrow(/cost_snapshots_amounts_check/);
    await expect(
      prisma.recipeCalculation.create({
        data: {
          ...calculationData(),
          costSnapshots: { create: [{ ...ingredientSnapshot, perCookie: "-1" }] },
        },
      }),
    ).rejects.toThrow(/cost_snapshots_amounts_check/);
  });
});
