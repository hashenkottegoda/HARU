// M5 task T5.1: the database guards for cookie types and versioned recipes (ARCH §4.7, §5.2,
// §5.4). Rows are written straight through Prisma so each constraint is tested on its own,
// without the service that later sits in front of it.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin } from "../../helpers/auth";
import { makeIngredient } from "../../helpers/inventory";

const prisma = createTestPrisma();
let admin: { id: string };
let flour: string;
let eggs: string;

beforeAll(async () => {
  admin = await newAdmin({ name: "Recipe Keeper" });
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
});
afterAll(async () => {
  await db.$disconnect();
  await prisma.$disconnect();
});

function makeRecipe(name = "Classic Chocolate Chip") {
  // name_key is overwritten by the trigger; any value satisfies the type.
  return prisma.recipe.create({ data: { name, nameKey: "", createdById: admin.id } });
}

function makeVersion(
  recipeId: string,
  overrides: Partial<Prisma.RecipeVersionUncheckedCreateInput> = {},
) {
  return prisma.recipeVersion.create({
    data: {
      recipeId,
      versionNumber: 1,
      standardCookieWeightG: "50",
      expectedYield: 12,
      estimatedDoughG: "600",
      idempotencyKey: randomUUID(),
      createdById: admin.id,
      ...overrides,
    },
  });
}

type LineData = { ingredientId: string; qty: string };

/** A version saved together with its lines, in one statement (lines can't be added later). */
function versionWith(recipeId: string, lines: LineData[], versionNumber = 1) {
  return makeVersion(recipeId, {
    versionNumber,
    lines: { create: lines.map((line, sortOrder) => ({ ...line, sortOrder })) },
  });
}

describe("cookie types", () => {
  it("sets name_key with Postgres lower() and rejects a name that differs only in case", async () => {
    const recipe = await makeRecipe("Double ΟΔΟΣ Chocolate");
    const [row] = await prisma.$queryRaw<{ name_key: string; lowered: string }[]>`
      SELECT name_key, lower(name) AS lowered FROM recipes WHERE id = ${recipe.id}`;
    expect(row?.name_key).toBe(row?.lowered);
    await expect(makeRecipe("double οδοσ CHOCOLATE")).rejects.toThrow(/name_key/);
  });

  it("rejects names that are blank, padded or longer than 100 characters", async () => {
    for (const name of ["", "  ", " Padded", "x".repeat(101)]) {
      await expect(makeRecipe(name)).rejects.toThrow(/recipes_name_check/);
    }
    await expect(makeRecipe("x".repeat(100))).resolves.toBeTruthy();
  });

  it("can't be deleted once it has a version", async () => {
    const recipe = await makeRecipe();
    await makeVersion(recipe.id);
    await expect(prisma.recipe.delete({ where: { id: recipe.id } })).rejects.toThrow();
  });
});

describe("recipe version amounts", () => {
  it.each([
    ["version_number 0", { versionNumber: 0 }],
    ["zero cookie weight", { standardCookieWeightG: "0" }],
    ["zero expected yield", { expectedYield: 0 }],
    ["negative estimated dough", { estimatedDoughG: "-1" }],
    ["zero measured dough", { measuredDoughG: "0" }],
  ])("rejects %s", async (_label, overrides) => {
    const recipe = await makeRecipe();
    await expect(makeVersion(recipe.id, overrides)).rejects.toThrow(
      /recipe_versions_amounts_check/,
    );
  });

  it("needs a base dough weight above 0: an estimate of 0 only with a measured weight", async () => {
    const recipe = await makeRecipe();
    await expect(
      makeVersion(recipe.id, { estimatedDoughG: "0", measuredDoughG: null }),
    ).rejects.toThrow(/recipe_versions_base_dough_check/);
    await expect(
      makeVersion(recipe.id, { estimatedDoughG: "0", measuredDoughG: "600" }),
    ).resolves.toBeTruthy();
  });

  it("numbers versions uniquely per cookie type", async () => {
    const a = await makeRecipe("A");
    const b = await makeRecipe("B");
    await makeVersion(a.id);
    await expect(makeVersion(b.id)).resolves.toBeTruthy();
    await expect(makeVersion(a.id)).rejects.toThrow(/version_number/);
  });
});

describe("immutable versions", () => {
  it("rejects any UPDATE except archived_at, and every DELETE", async () => {
    const recipe = await makeRecipe();
    const version = await makeVersion(recipe.id);
    // Raw SQL, because Prisma reports the trigger's restrict_violation without its message.
    const id = version.id;
    for (const update of [
      prisma.$executeRaw`UPDATE recipe_versions SET expected_yield = 13 WHERE id = ${id}`,
      prisma.$executeRaw`UPDATE recipe_versions SET standard_cookie_weight_g = 51 WHERE id = ${id}`,
      prisma.$executeRaw`UPDATE recipe_versions SET measured_dough_g = 590 WHERE id = ${id}`,
      prisma.$executeRaw`UPDATE recipe_versions SET notes = 'edited' WHERE id = ${id}`,
      prisma.$executeRaw`UPDATE recipe_versions SET version_number = 2 WHERE id = ${id}`,
      prisma.$executeRaw`UPDATE recipe_versions SET archived_at = now(), notes = 'sneaky' WHERE id = ${id}`,
    ]) {
      await expect(update).rejects.toThrow(/recipe_versions is immutable: UPDATE/);
    }
    await expect(
      prisma.recipeVersion.update({ where: { id }, data: { expectedYield: 13 } }),
    ).rejects.toThrow();
    await expect(prisma.$executeRaw`DELETE FROM recipe_versions`).rejects.toThrow(
      /recipe_versions is immutable: DELETE/,
    );

    const archived = await prisma.recipeVersion.update({
      where: { id: version.id },
      data: { archivedAt: new Date() },
    });
    expect(archived.archivedAt).not.toBeNull();
    const restored = await prisma.recipeVersion.update({
      where: { id: version.id },
      data: { archivedAt: null },
    });
    expect({ ...restored, archivedAt: undefined }).toEqual({ ...version, archivedAt: undefined });
  });

  it("rejects UPDATE and DELETE of recipe lines", async () => {
    const recipe = await makeRecipe();
    await versionWith(recipe.id, [{ ingredientId: flour, qty: "250" }]);
    await expect(prisma.$executeRaw`UPDATE recipe_ingredients SET qty = 300`).rejects.toThrow(
      /recipe_ingredients is append-only: UPDATE/,
    );
    await expect(prisma.$executeRaw`DELETE FROM recipe_ingredients`).rejects.toThrow(
      /recipe_ingredients is append-only: DELETE/,
    );
    await expect(prisma.recipeIngredient.deleteMany()).rejects.toThrow();
  });
});

describe("current version", () => {
  it("must be a version of the same cookie type", async () => {
    const a = await makeRecipe("A");
    const b = await makeRecipe("B");
    const bVersion = await makeVersion(b.id);
    await expect(
      prisma.recipe.update({ where: { id: a.id }, data: { currentVersionId: bVersion.id } }),
    ).rejects.toThrow(/can't use version/);

    const aVersion = await makeVersion(a.id);
    const updated = await prisma.recipe.update({
      where: { id: a.id },
      data: { currentVersionId: aVersion.id },
    });
    expect(updated.currentVersionId).toBe(aVersion.id);
  });

  it("can't be archived, and an archived version can't become current", async () => {
    const recipe = await makeRecipe();
    const v1 = await makeVersion(recipe.id);
    const v2 = await makeVersion(recipe.id, { versionNumber: 2 });
    await prisma.recipe.update({ where: { id: recipe.id }, data: { currentVersionId: v2.id } });

    await expect(
      prisma.recipeVersion.update({ where: { id: v2.id }, data: { archivedAt: new Date() } }),
    ).rejects.toThrow(/is current and can't be archived/);

    await prisma.recipeVersion.update({ where: { id: v1.id }, data: { archivedAt: new Date() } });
    await expect(
      prisma.recipe.update({ where: { id: recipe.id }, data: { currentVersionId: v1.id } }),
    ).rejects.toThrow(/can't use version/);
  });
});

describe("recipe lines", () => {
  it("rejects a zero or negative quantity", async () => {
    const recipe = await makeRecipe();
    for (const qty of ["0", "-5"]) {
      await expect(versionWith(recipe.id, [{ ingredientId: flour, qty }])).rejects.toThrow(
        /recipe_ingredients_qty_check/,
      );
    }
  });

  it("can only be written in the transaction that saved their version", async () => {
    const recipe = await makeRecipe();
    const saved = await versionWith(recipe.id, [{ ingredientId: flour, qty: "250" }]);
    await expect(
      prisma.recipeIngredient.create({
        data: { recipeVersionId: saved.id, ingredientId: eggs, qty: "2", sortOrder: 1 },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRaw`INSERT INTO recipe_ingredients (id, recipe_version_id, ingredient_id, qty, sort_order)
                         VALUES (${randomUUID()}, ${saved.id}, ${eggs}, 2, 1)`,
    ).rejects.toThrow(/is already saved: its lines can't change/);
    // Touching the version first (a no-op archive update gives the row a new xmin) doesn't
    // reopen it: the guard checks the transaction that inserted it (M6 QA D1, D-42).
    await expect(
      prisma.$transaction([
        prisma.$executeRaw`UPDATE recipe_versions SET archived_at = archived_at WHERE id = ${saved.id}`,
        prisma.$executeRaw`INSERT INTO recipe_ingredients (id, recipe_version_id, ingredient_id, qty, sort_order)
                           VALUES (${randomUUID()}, ${saved.id}, ${eggs}, 2, 1)`,
      ]),
    ).rejects.toThrow(/is already saved: its lines can't change/);

    // Separate statements are fine inside the transaction that inserts the version.
    const lines = await prisma.$transaction(async (tx) => {
      const version = await tx.recipeVersion.create({
        data: {
          recipeId: recipe.id,
          versionNumber: 2,
          standardCookieWeightG: "50",
          expectedYield: 12,
          estimatedDoughG: "350",
          idempotencyKey: randomUUID(),
          createdById: admin.id,
        },
      });
      await tx.recipeIngredient.create({
        data: { recipeVersionId: version.id, ingredientId: flour, qty: "250", sortOrder: 0 },
      });
      await tx.recipeIngredient.create({
        data: { recipeVersionId: version.id, ingredientId: eggs, qty: "2", sortOrder: 1 },
      });
      return tx.recipeIngredient.count({ where: { recipeVersionId: version.id } });
    });
    expect(lines).toBe(2);
  });

  it("allows each ingredient once per version", async () => {
    const recipe = await makeRecipe();
    await expect(
      versionWith(recipe.id, [
        { ingredientId: flour, qty: "250" },
        { ingredientId: flour, qty: "10" },
      ]),
    ).rejects.toThrow(/ingredient_id/);
  });

  it("requires whole numbers for piece ingredients only", async () => {
    const recipe = await makeRecipe();
    for (const qty of ["1.5", "0.0001"]) {
      await expect(versionWith(recipe.id, [{ ingredientId: eggs, qty }])).rejects.toThrow(
        /whole numbers/,
      );
    }
    await expect(
      versionWith(recipe.id, [
        { ingredientId: eggs, qty: "2" },
        { ingredientId: flour, qty: "250.5" },
      ]),
    ).resolves.toBeTruthy();
  });

  it("locks the ingredient's base unit once a recipe uses it", async () => {
    const butter = await makeIngredient(admin.id, { name: "Butter", category: "DAIRY_FAT" });
    await expect(
      prisma.ingredient.update({ where: { id: butter }, data: { baseUnit: "ML" } }),
    ).resolves.toBeTruthy();
    await prisma.ingredient.update({ where: { id: butter }, data: { baseUnit: "G" } });

    const recipe = await makeRecipe();
    await versionWith(recipe.id, [{ ingredientId: butter, qty: "100" }]);
    await expect(
      prisma.ingredient.update({ where: { id: butter }, data: { baseUnit: "ML" } }),
    ).rejects.toThrow(/locked: recipes use it/);
    // Other edits are still allowed.
    await expect(
      prisma.ingredient.update({ where: { id: butter }, data: { notes: "Salted" } }),
    ).resolves.toBeTruthy();
  });
});
