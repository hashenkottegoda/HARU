// M5 task T5.2: creating cookie types and saving recipe versions (ARCH §4.7, §6.4, D-37, D-38).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { G10 } from "../../helpers/golden";
import { ingredientSchema } from "@/features/inventory/schemas";
import { setIngredientArchived, updateIngredient } from "@/features/inventory/service";
import { createCookieType, saveRecipeVersion } from "@/features/recipes/service";
import { db } from "@/lib/db";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin } from "../../helpers/auth";
import { makeIngredient } from "../../helpers/inventory";
import { cookieTypeInput, versionInput } from "../../helpers/recipes";

const prisma = createTestPrisma();
let admin: { id: string };
let flour: string;
let butter: string;
let milk: string;
let eggs: string;

beforeAll(async () => {
  admin = await newAdmin({ name: "Recipe Writer" });
});
beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, ingredients, purchase_options, ingredient_purchases, stock_movements CASCADE`;
  flour = await makeIngredient(admin.id, { name: "Flour", category: "FLOUR_GRAIN" });
  butter = await makeIngredient(admin.id, { name: "Butter", category: "DAIRY_FAT" });
  milk = await makeIngredient(admin.id, {
    name: "Milk",
    category: "DAIRY_FAT",
    baseUnit: "ML",
    gramsPerUnit: "1.03",
  });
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

/** The G-10 recipe: 300 g flour, 200 g butter, 50 ml milk, 2 eggs. */
function g10Lines() {
  const ids = { flour, butter, milk, eggs };
  const units = { flour: "g", butter: "g", milk: "ml", eggs: "piece" } as const;
  return G10.lines.map((line) => ({
    ingredientId: ids[line.name as keyof typeof ids],
    qty: line.qty,
    unit: units[line.name as keyof typeof units],
  }));
}

function unwrap<T>(result: { ok: true; data: T } | { ok: false; code: string; message: string }) {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.data;
}

async function versionRow(id: string) {
  return prisma.recipeVersion.findUniqueOrThrow({
    where: { id },
    include: { lines: { orderBy: { sortOrder: "asc" } } },
  });
}

describe("createCookieType", () => {
  it("creates version 1 with the G-10 dough estimate and makes it current", async () => {
    const input = cookieTypeInput(g10Lines(), { name: "Classic Chocolate Chip" });
    const saved = unwrap(await createCookieType(input, admin.id));
    expect(saved.versionNumber).toBe(1);

    const recipe = await prisma.recipe.findUniqueOrThrow({ where: { id: saved.recipeId } });
    expect(recipe).toMatchObject({
      name: "Classic Chocolate Chip",
      nameKey: "classic chocolate chip",
      currentVersionId: saved.versionId,
      createdById: admin.id,
    });
    const version = await versionRow(saved.versionId);
    expect(version.estimatedDoughG.toString()).toBe(G10.estimatedDoughG);
    expect(version.measuredDoughG).toBeNull();
    expect(version.lines.map((line) => [line.ingredientId, line.qty.toString()])).toEqual([
      [flour, "300"],
      [butter, "200"],
      [milk, "50"],
      [eggs, "2"],
    ]);
  });

  it("stores kg quantities in grams", async () => {
    const saved = unwrap(
      await createCookieType(
        cookieTypeInput([{ ingredientId: flour, qty: "1.25", unit: "kg" }]),
        admin.id,
      ),
    );
    const version = await versionRow(saved.versionId);
    expect(version.lines[0]?.qty.toString()).toBe("1250");
    expect(version.estimatedDoughG.toString()).toBe("1250");
  });

  it("rejects a name that differs only in case or spacing, with a field error", async () => {
    unwrap(
      await createCookieType(cookieTypeInput(g10Lines(), { name: "Double Chocolate" }), admin.id),
    );
    const again = await createCookieType(
      cookieTypeInput(g10Lines(), { name: "  double   CHOCOLATE " }),
      admin.id,
    );
    expect(again).toEqual({
      ok: false,
      code: "DUPLICATE_NAME",
      message: "A cookie type with this name already exists.",
      fieldErrors: { name: ["A cookie type with this name already exists."] },
    });
    expect(await prisma.recipe.count()).toBe(1);
    expect(await prisma.recipeVersion.count()).toBe(1);
  });

  it("returns the first result when the same form is submitted twice, even in parallel", async () => {
    const input = cookieTypeInput(g10Lines());
    const first = unwrap(await createCookieType(input, admin.id));
    expect(unwrap(await createCookieType(input, admin.id))).toEqual(first);

    const parallel = cookieTypeInput(g10Lines());
    const results = await Promise.all([
      createCookieType(parallel, admin.id),
      createCookieType(parallel, admin.id),
    ]);
    const [a, b] = results.map(unwrap);
    expect(a).toEqual(b);
    expect(await prisma.recipe.count()).toBe(2);
    expect(await prisma.recipeVersion.count()).toBe(2);
  });

  it("rejects archived and unknown ingredients and unit mismatches, writing nothing", async () => {
    await setIngredientArchived(butter, true);
    const result = await createCookieType(
      cookieTypeInput([
        { ingredientId: flour, qty: "100", unit: "ml" },
        { ingredientId: butter, qty: "100", unit: "g" },
        { ingredientId: randomUUID(), qty: "1", unit: "g" },
        { ingredientId: eggs, qty: "2", unit: "piece" },
      ]),
      admin.id,
    );
    expect(result).toEqual({
      ok: false,
      code: "INVALID_LINES",
      message: "Check the highlighted ingredients and try again.",
      fieldErrors: {
        "lines.0.unit": ["Choose a unit that matches the ingredient's base unit."],
        "lines.1.ingredientId": ["Butter is archived. Remove it or restore the ingredient first."],
        "lines.2.ingredientId": ["This ingredient no longer exists"],
      },
    });
    expect(await prisma.recipe.count()).toBe(0);
    expect(await prisma.recipeVersion.count()).toBe(0);
  });

  it("refuses a gram quantity typed for a piece ingredient (eggs stay whole)", async () => {
    const result = await createCookieType(
      cookieTypeInput([{ ingredientId: eggs, qty: "1.5", unit: "g" }]),
      admin.id,
    );
    expect(result).toMatchObject({
      ok: false,
      fieldErrors: { "lines.0.unit": ["Choose a unit that matches the ingredient's base unit."] },
    });
  });
});

describe("saveRecipeVersion", () => {
  async function classic() {
    return unwrap(await createCookieType(cookieTypeInput(g10Lines()), admin.id));
  }

  it("saves an edit as version n+1 and leaves version n exactly as it was", async () => {
    const v1 = await classic();
    const before = await versionRow(v1.versionId);

    const lines = g10Lines().map((line) =>
      line.ingredientId === eggs ? { ...line, qty: "3" } : line,
    );
    const v2 = unwrap(
      await saveRecipeVersion(
        versionInput(v1.recipeId, v1.versionId, lines, {
          measuredDoughG: "690",
          expectedYield: "13",
        }),
        admin.id,
      ),
    );
    expect(v2).toMatchObject({ recipeId: v1.recipeId, versionNumber: 2 });

    expect(await versionRow(v1.versionId)).toEqual(before);
    const after = await versionRow(v2.versionId);
    expect(after.estimatedDoughG.toString()).toBe("701.5");
    expect(after.measuredDoughG?.toString()).toBe("690");
    expect(after.expectedYield).toBe(13);
    const recipe = await prisma.recipe.findUniqueOrThrow({ where: { id: v1.recipeId } });
    expect(recipe.currentVersionId).toBe(v2.versionId);
  });

  it("creates a new version even when nothing changed", async () => {
    const v1 = await classic();
    const v2 = unwrap(
      await saveRecipeVersion(versionInput(v1.recipeId, v1.versionId, g10Lines()), admin.id),
    );
    expect(v2.versionNumber).toBe(2);
    expect(v2.versionId).not.toBe(v1.versionId);
  });

  it("refuses a save based on an older version", async () => {
    const v1 = await classic();
    unwrap(await saveRecipeVersion(versionInput(v1.recipeId, v1.versionId, g10Lines()), admin.id));
    const stale = await saveRecipeVersion(
      versionInput(v1.recipeId, v1.versionId, g10Lines()),
      admin.id,
    );
    expect(stale).toEqual({
      ok: false,
      code: "STALE_VERSION",
      message: "This recipe was changed after you opened it. Reload to see the latest version.",
    });
    expect(await prisma.recipeVersion.count()).toBe(2);
  });

  it("two parallel edits of the same version: one saves v2, the other is told to reload", async () => {
    const v1 = await classic();
    const results = await Promise.all([
      saveRecipeVersion(versionInput(v1.recipeId, v1.versionId, g10Lines()), admin.id),
      saveRecipeVersion(versionInput(v1.recipeId, v1.versionId, g10Lines()), admin.id),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.code === "STALE_VERSION")).toHaveLength(1);
    const numbers = await prisma.recipeVersion.findMany({
      where: { recipeId: v1.recipeId },
      select: { versionNumber: true },
      orderBy: { versionNumber: "asc" },
    });
    expect(numbers.map((v) => v.versionNumber)).toEqual([1, 2]);
  });

  it("a double-clicked save returns the same version, sequentially and in parallel", async () => {
    const v1 = await classic();
    const input = versionInput(v1.recipeId, v1.versionId, g10Lines());
    const results = await Promise.all([
      saveRecipeVersion(input, admin.id),
      saveRecipeVersion(input, admin.id),
    ]);
    const [a, b] = results.map(unwrap);
    expect(a).toEqual(b);
    expect(unwrap(await saveRecipeVersion(input, admin.id))).toEqual(a);
    expect(await prisma.recipeVersion.count()).toBe(2);
  });

  it("refuses an unknown or archived cookie type", async () => {
    const missing = await saveRecipeVersion(
      versionInput(randomUUID(), randomUUID(), g10Lines()),
      admin.id,
    );
    expect(missing).toMatchObject({ ok: false, code: "NOT_FOUND" });

    const v1 = await classic();
    await prisma.recipe.update({ where: { id: v1.recipeId }, data: { archivedAt: new Date() } });
    const archived = await saveRecipeVersion(
      versionInput(v1.recipeId, v1.versionId, g10Lines()),
      admin.id,
    );
    expect(archived).toMatchObject({ ok: false, code: "ARCHIVED" });
  });

  it("refuses an ingredient archived since version 1, but version 1 keeps it", async () => {
    const v1 = await classic();
    await setIngredientArchived(milk, true);
    const result = await saveRecipeVersion(
      versionInput(v1.recipeId, v1.versionId, g10Lines()),
      admin.id,
    );
    expect(result).toMatchObject({
      ok: false,
      code: "INVALID_LINES",
      fieldErrors: {
        "lines.2.ingredientId": ["Milk is archived. Remove it or restore the ingredient first."],
      },
    });
    expect((await versionRow(v1.versionId)).lines.map((l) => l.ingredientId)).toContain(milk);
  });
});

describe("form keys and dough weight (QA T5.2 D2, D3)", () => {
  it("refuses a key that another form already used, writing nothing", async () => {
    const a = unwrap(await createCookieType(cookieTypeInput(g10Lines()), admin.id));
    const b = unwrap(await createCookieType(cookieTypeInput(g10Lines()), admin.id));
    const aKey = (await prisma.recipeVersion.findUniqueOrThrow({ where: { id: a.versionId } }))
      .idempotencyKey;
    const reused = {
      ok: false,
      code: "FORM_REUSED",
      message: "This form was already used. Reload the page and try again.",
    };
    expect(
      await saveRecipeVersion(
        versionInput(b.recipeId, b.versionId, g10Lines(), { idempotencyKey: aKey }),
        admin.id,
      ),
    ).toEqual(reused);
    expect(
      await createCookieType(
        cookieTypeInput(g10Lines(), { name: "Brand new", idempotencyKey: aKey }),
        admin.id,
      ),
    ).toEqual(reused);
    expect(await prisma.recipeVersion.count()).toBe(2);
    expect(await prisma.recipe.count()).toBe(2);
  });

  it("needs a measured weight when the estimate rounds to 0 g", async () => {
    const extract = await makeIngredient(admin.id, {
      name: "Extract",
      category: "FLAVOURING",
      baseUnit: "ML",
      gramsPerUnit: "0.0001",
    });
    const lines = [{ ingredientId: extract, qty: "0.0001", unit: "ml" as const }];
    const message = "The estimated dough weight is 0 g. Enter the measured dough weight.";
    expect(await createCookieType(cookieTypeInput(lines), admin.id)).toEqual({
      ok: false,
      code: "NO_DOUGH_WEIGHT",
      message,
      fieldErrors: { measuredDoughG: [message] },
    });
    const measured = unwrap(
      await createCookieType(cookieTypeInput(lines, { measuredDoughG: "5" }), admin.id),
    );
    const version = await versionRow(measured.versionId);
    expect(version.estimatedDoughG.toString()).toBe("0");
    expect(version.measuredDoughG?.toString()).toBe("5");
  });
});

describe("ingredient base unit", () => {
  it("is locked with a field error once a recipe uses the ingredient", async () => {
    unwrap(await createCookieType(cookieTypeInput(g10Lines()), admin.id));
    const result = await updateIngredient(
      milk,
      ingredientSchema.parse({ name: "Milk", category: "DAIRY_FAT", baseUnit: "G" }),
    );
    expect(result).toEqual({
      ok: false,
      code: "BASE_UNIT_LOCKED",
      message: "The base unit can't change once a recipe uses this ingredient.",
      fieldErrors: { baseUnit: ["The base unit can't change once a recipe uses this ingredient."] },
    });
  });

  it("waits for a recipe save in progress, then refuses the change", async () => {
    // A recipe save holds a share lock on its ingredients, so a concurrent unit change sees
    // the committed line instead of slipping past the check.
    const [saved, change] = await Promise.all([
      createCookieType(cookieTypeInput([{ ingredientId: milk, qty: "50", unit: "ml" }]), admin.id),
      updateIngredient(
        milk,
        ingredientSchema.parse({ name: "Milk", category: "DAIRY_FAT", baseUnit: "G" }),
      ),
    ]);
    const milkRow = await prisma.ingredient.findUniqueOrThrow({ where: { id: milk } });
    if (saved.ok) {
      expect(change).toMatchObject({ ok: false, code: "BASE_UNIT_LOCKED" });
      expect(milkRow.baseUnit).toBe("ML");
    } else {
      // The unit change won the race, so the ml line no longer matches.
      expect(change.ok).toBe(true);
      expect(saved).toMatchObject({ code: "INVALID_LINES" });
      expect(milkRow.baseUnit).toBe("G");
    }
  });
});
