// M5 task T5.4: recipe reads with costs at today's estimate unit costs (§4.6, §4.7), and the
// recipe Server Actions.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { G10 } from "../../helpers/golden";
import { listRecipeFormIngredients } from "@/features/inventory/queries";
import { setIngredientArchived } from "@/features/inventory/service";
import * as actions from "@/features/recipes/actions";
import { getCookieType, getRecipeVersion, listCookieTypes } from "@/features/recipes/queries";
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
let butter: string;
let milk: string;
let eggs: string;

beforeAll(async () => {
  admin = await newAdmin({ name: "Recipe Reader" });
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
  // Flour Rs. 0.30/g and eggs Rs. 60 each from stock (WAC); butter Rs. 1.80/g from a saved
  // pack size only (LATEST_PRICE); milk has no price at all.
  await buy(admin.id, { ingredientId: flour, newPackSize: "1000", pricePerPack: "300" });
  await buy(admin.id, {
    ingredientId: eggs,
    newPackSize: "10",
    newPackUnit: "piece",
    pricePerPack: "600",
  });
  await makeOption(admin.id, butter, { packSize: "500", latestPrice: "900" });
});
afterAll(async () => {
  await prisma.$disconnect();
});

function unwrap<T>(result: { ok: true; data: T } | { ok: false; code: string; message: string }) {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.data;
}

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

async function classic() {
  return unwrap(
    await createCookieType(
      cookieTypeInput(g10Lines(), { name: "Classic Chocolate Chip" }),
      admin.id,
    ),
  );
}

describe("getRecipeVersion", () => {
  it("costs each line at its estimate unit cost and flags a line without a price", async () => {
    const { versionId, recipeId } = await classic();
    const view = await getRecipeVersion(versionId);
    expect(view).toMatchObject({
      id: versionId,
      recipeId,
      recipeName: "Classic Chocolate Chip",
      versionNumber: 1,
      isCurrent: true,
      archived: false,
      standardCookieWeightG: "50",
      expectedYield: 12,
      estimatedDoughG: "651.5",
      measuredDoughG: null,
      baseDoughG: "651.5000",
      usesMeasuredDough: false,
      suggestedYield: 13,
      createdByName: "Recipe Reader",
    });
    expect(view?.lines.map((l) => [l.name, l.qty, l.unitCost, l.lineCost, l.costSource])).toEqual([
      ["Flour", "300", "0.3", "90", "WAC"],
      ["Butter", "200", "1.8", "360", "LATEST_PRICE"],
      ["Milk", "50", null, null, "NONE"],
      ["Eggs", "2", "60", "120", "WAC"],
    ]);
    // Rs. 570 over 651.5 g; per cookie = 570 × 50 / 651.5 = 43.74520… Costs leave unrounded (40
    // significant digits) and are rounded once, for display (QA M5 D4).
    expect(view?.cost).toEqual({
      recipeCost: "570",
      costPerGram: "0.8749040675364543361473522640061396776669",
      costPerCookie: "43.74520337682271680736761320030698388335",
      complete: false,
      source: "NONE",
    });
  });

  it("is complete once every line has a price, with the weakest line's source", async () => {
    await makeOption(admin.id, milk, { packSize: "1000", packUnit: "ml", latestPrice: "400" });
    const { versionId } = await classic();
    expect((await getRecipeVersion(versionId))?.cost).toEqual({
      recipeCost: "590",
      costPerGram: "0.9056024558710667689946277820414428242517",
      costPerCookie: "45.28012279355333844973138910207214121259",
      complete: true,
      source: "LATEST_PRICE",
    });
  });

  it("uses the measured dough weight when recorded, and labels it", async () => {
    const { recipeId, versionId } = await classic();
    const v2 = unwrap(
      await saveRecipeVersion(
        versionInput(recipeId, versionId, g10Lines(), { measuredDoughG: "600" }),
        admin.id,
      ),
    );
    const view = await getRecipeVersion(v2.versionId);
    expect(view).toMatchObject({
      versionNumber: 2,
      isCurrent: true,
      measuredDoughG: "600",
      baseDoughG: "600.0000",
      usesMeasuredDough: true,
      suggestedYield: 12,
      // Rs. 570 × 50 / 600
      cost: { recipeCost: "570", costPerGram: "0.95", costPerCookie: "47.5" },
    });
    expect((await getRecipeVersion(versionId))?.isCurrent).toBe(false);
  });

  it("still shows an archived ingredient in an old version", async () => {
    const { versionId } = await classic();
    unwrap(await setIngredientArchived(flour, true));
    const view = await getRecipeVersion(versionId);
    expect(view?.lines.find((l) => l.name === "Flour")).toMatchObject({
      ingredientArchived: true,
      lineCost: "90",
    });
  });

  it("returns null for an unknown version", async () => {
    expect(await getRecipeVersion(randomUUID())).toBeNull();
  });
});

describe("listCookieTypes and getCookieType", () => {
  it("lists cookie types by name with the current version's cost; archived on request", async () => {
    const { recipeId, versionId } = await classic();
    unwrap(await saveRecipeVersion(versionInput(recipeId, versionId, g10Lines()), admin.id));
    const oat = unwrap(
      await createCookieType(
        cookieTypeInput([{ ingredientId: flour, qty: "500", unit: "g" }], { name: "Anzac" }),
        admin.id,
      ),
    );
    unwrap(await setCookieTypeArchived(oat.recipeId, true));

    const list = await listCookieTypes();
    expect(list).toEqual([
      {
        id: recipeId,
        name: "Classic Chocolate Chip",
        archived: false,
        image: null,
        currentVersion: {
          id: expect.any(String),
          versionNumber: 2,
          cost: expect.objectContaining({
            costPerCookie: "43.74520337682271680736761320030698388335",
            complete: false,
          }),
        },
      },
    ]);
    const all = await listCookieTypes({ archived: true });
    expect(all.map((row) => [row.name, row.archived, row.currentVersion?.cost.source])).toEqual([
      ["Anzac", true, "WAC"],
      ["Classic Chocolate Chip", false, "NONE"],
    ]);
  });

  it("returns a cookie type with its versions newest first", async () => {
    const { recipeId, versionId } = await classic();
    const v2 = unwrap(
      await saveRecipeVersion(versionInput(recipeId, versionId, g10Lines()), admin.id),
    );
    unwrap(await setRecipeVersionArchived(versionId, true));
    expect(await getCookieType(recipeId)).toEqual({
      id: recipeId,
      name: "Classic Chocolate Chip",
      description: null,
      archived: false,
      image: null,
      currentVersionId: v2.versionId,
      versions: [
        {
          id: v2.versionId,
          versionNumber: 2,
          archived: false,
          createdAt: expect.any(String),
          createdByName: "Recipe Reader",
        },
        {
          id: versionId,
          versionNumber: 1,
          archived: true,
          createdAt: expect.any(String),
          createdByName: "Recipe Reader",
        },
      ],
    });
    expect(await getCookieType(randomUUID())).toBeNull();
  });
});

describe("listRecipeFormIngredients", () => {
  it("lists active ingredients with grams per unit and estimate unit cost", async () => {
    unwrap(await setIngredientArchived(milk, true));
    expect(await listRecipeFormIngredients()).toEqual([
      {
        id: butter,
        name: "Butter",
        baseUnit: "G",
        gramsPerUnit: "1",
        unitCost: "1.8",
        costSource: "LATEST_PRICE",
      },
      {
        id: eggs,
        name: "Eggs",
        baseUnit: "PIECE",
        gramsPerUnit: "50",
        unitCost: "60",
        costSource: "WAC",
      },
      {
        id: flour,
        name: "Flour",
        baseUnit: "G",
        gramsPerUnit: "1",
        unitCost: "0.3",
        costSource: "WAC",
      },
    ]);
  });
});

describe("recipe actions", () => {
  it("create → save v2 → rename → archive v1 → archive type through the Server Actions", async () => {
    useCookie(await signIn(admin.email));
    const created = unwrap(
      await actions.createCookieType({
        idempotencyKey: randomUUID(),
        name: "Classic Chocolate Chip",
        standardCookieWeightG: "50",
        expectedYield: "12",
        lines: g10Lines(),
      }),
    );
    const v2 = unwrap(
      await actions.saveRecipeVersion({
        idempotencyKey: randomUUID(),
        recipeId: created.recipeId,
        baseVersionId: created.versionId,
        standardCookieWeightG: "60",
        expectedYield: "10",
        lines: g10Lines(),
      }),
    );
    expect(v2.versionNumber).toBe(2);
    expect(
      await actions.updateCookieType({ recipeId: created.recipeId, name: "Classic Choc Chip" }),
    ).toEqual({ ok: true, data: { recipeId: created.recipeId } });
    expect(
      await actions.archiveRecipeVersion({ versionId: created.versionId, archived: true }),
    ).toEqual({ ok: true, data: { recipeId: created.recipeId, versionId: created.versionId } });
    expect(
      (await actions.archiveRecipeVersion({ versionId: v2.versionId, archived: true })).ok,
    ).toBe(false);
    expect(await actions.archiveCookieType({ recipeId: created.recipeId, archived: true })).toEqual(
      { ok: true, data: { recipeId: created.recipeId } },
    );
    expect(await getCookieType(created.recipeId)).toMatchObject({
      name: "Classic Choc Chip",
      archived: true,
      currentVersionId: v2.versionId,
    });
  });

  it("returns field errors from the schema", async () => {
    useCookie(await signIn(admin.email));
    const result = await actions.createCookieType({
      idempotencyKey: randomUUID(),
      name: "Pieces",
      standardCookieWeightG: "50",
      expectedYield: "12",
      lines: [{ ingredientId: eggs, qty: "1.5", unit: "piece" }],
    });
    expect(result).toEqual({
      ok: false,
      code: "VALIDATION",
      message: "Check the highlighted fields and try again.",
      fieldErrors: { "lines.0.qty": ["Enter a whole number of pieces above 0"] },
    });
  });

  it("refuses every call without a session and writes nothing", async () => {
    const { recipeId, versionId } = await classic();
    useCookie(null);
    const calls: (() => Promise<unknown>)[] = [
      () =>
        actions.createCookieType({
          idempotencyKey: randomUUID(),
          name: "Sneaky",
          standardCookieWeightG: "50",
          expectedYield: "12",
          lines: g10Lines(),
        }),
      () =>
        actions.saveRecipeVersion({
          idempotencyKey: randomUUID(),
          recipeId,
          baseVersionId: versionId,
          standardCookieWeightG: "50",
          expectedYield: "12",
          lines: g10Lines(),
        }),
      () => actions.updateCookieType({ recipeId, name: "Renamed" }),
      () => actions.archiveCookieType({ recipeId, archived: true }),
      () => actions.archiveRecipeVersion({ versionId, archived: true }),
    ];
    for (const call of calls) {
      const error = await call().then(
        () => null,
        (e: unknown) => e,
      );
      expect(redirectTarget(error)).toBe("/login");
    }
    expect(await prisma.recipe.count()).toBe(1);
    expect(await prisma.recipeVersion.count()).toBe(1);
    expect(await getCookieType(recipeId)).toMatchObject({
      name: "Classic Chocolate Chip",
      archived: false,
    });
  });
});
