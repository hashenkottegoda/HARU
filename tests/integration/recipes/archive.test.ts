// M5 task T5.3: renaming cookie types and archiving cookie types and versions (ARCH §4.7, D-37).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { updateCookieTypeSchema } from "@/features/recipes/schemas";
import {
  createCookieType,
  saveRecipeVersion,
  setCookieTypeArchived,
  setRecipeVersionArchived,
  updateCookieType,
} from "@/features/recipes/service";
import { db } from "@/lib/db";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin } from "../../helpers/auth";
import { makeIngredient } from "../../helpers/inventory";
import { cookieTypeInput, versionInput } from "../../helpers/recipes";

const prisma = createTestPrisma();
let admin: { id: string };
let flour: string;

beforeAll(async () => {
  admin = await newAdmin({ name: "Recipe Archiver" });
});
beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, ingredients, purchase_options, ingredient_purchases, stock_movements CASCADE`;
  flour = await makeIngredient(admin.id, { name: "Flour", category: "FLOUR_GRAIN" });
});
afterAll(async () => {
  await db.$disconnect();
  await prisma.$disconnect();
});

function unwrap<T>(result: { ok: true; data: T } | { ok: false; code: string; message: string }) {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.data;
}

const lines = (qty: string) => [{ ingredientId: flour, qty, unit: "g" as const }];

/** A cookie type with versions 1 and 2 (2 is current). */
async function twoVersions(name = "Classic Chocolate Chip") {
  const v1 = unwrap(await createCookieType(cookieTypeInput(lines("300"), { name }), admin.id));
  const v2 = unwrap(
    await saveRecipeVersion(versionInput(v1.recipeId, v1.versionId, lines("320")), admin.id),
  );
  return { recipeId: v1.recipeId, v1: v1.versionId, v2: v2.versionId };
}

function rename(recipeId: string, name: string, description?: string) {
  return updateCookieType(updateCookieTypeSchema.parse({ recipeId, name, description }));
}

describe("updateCookieType", () => {
  it("renames and re-describes without creating a version", async () => {
    const { recipeId } = await twoVersions();
    expect(await rename(recipeId, "  Double   Chocolate ", "Rich")).toEqual({
      ok: true,
      data: { recipeId },
    });
    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: recipeId },
      include: { _count: { select: { versions: true } } },
    });
    expect(recipe).toMatchObject({
      name: "Double Chocolate",
      nameKey: "double chocolate",
      description: "Rich",
      _count: { versions: 2 },
    });
    expect((await rename(recipeId, "Double Chocolate")).ok).toBe(true);
    expect((await prisma.recipe.findUniqueOrThrow({ where: { id: recipeId } })).description).toBe(
      null,
    );
  });

  it("refuses a name another cookie type has, regardless of case", async () => {
    await twoVersions("Oatmeal");
    const { recipeId } = await twoVersions("Shortbread");
    expect(await rename(recipeId, "OATMEAL")).toEqual({
      ok: false,
      code: "DUPLICATE_NAME",
      message: "A cookie type with this name already exists.",
      fieldErrors: { name: ["A cookie type with this name already exists."] },
    });
    // Changing only the case of its own name is fine.
    expect((await rename(recipeId, "SHORTBREAD")).ok).toBe(true);
  });

  it("reports an unknown cookie type", async () => {
    expect(await rename(randomUUID(), "Ghost")).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });
});

describe("setCookieTypeArchived", () => {
  it("archives and restores, and an archived cookie type can't get new versions", async () => {
    const { recipeId, v2 } = await twoVersions();
    expect(await setCookieTypeArchived(recipeId, true)).toEqual({ ok: true, data: { recipeId } });
    expect(
      (await prisma.recipe.findUniqueOrThrow({ where: { id: recipeId } })).archivedAt,
    ).not.toBeNull();
    const blocked = await saveRecipeVersion(versionInput(recipeId, v2, lines("330")), admin.id);
    expect(blocked).toMatchObject({ ok: false, code: "ARCHIVED" });

    expect((await setCookieTypeArchived(recipeId, false)).ok).toBe(true);
    expect(
      (await prisma.recipe.findUniqueOrThrow({ where: { id: recipeId } })).archivedAt,
    ).toBeNull();
    const saved = await saveRecipeVersion(versionInput(recipeId, v2, lines("330")), admin.id);
    expect(saved).toMatchObject({ ok: true, data: { versionNumber: 3 } });
  });

  it("reports an unknown cookie type", async () => {
    expect(await setCookieTypeArchived(randomUUID(), true)).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    });
  });
});

describe("setRecipeVersionArchived", () => {
  it("archives and restores an old version, leaving everything else unchanged", async () => {
    const { recipeId, v1, v2 } = await twoVersions();
    const before = await prisma.recipeVersion.findUniqueOrThrow({
      where: { id: v1 },
      include: { lines: true },
    });
    expect(await setRecipeVersionArchived(v1, true)).toEqual({
      ok: true,
      data: { recipeId, versionId: v1 },
    });
    const archived = await prisma.recipeVersion.findUniqueOrThrow({
      where: { id: v1 },
      include: { lines: true },
    });
    expect(archived.archivedAt).not.toBeNull();
    expect({ ...archived, archivedAt: null }).toEqual(before);
    expect(
      (await prisma.recipe.findUniqueOrThrow({ where: { id: recipeId } })).currentVersionId,
    ).toBe(v2);

    // A repeat keeps the first archive time.
    expect((await setRecipeVersionArchived(v1, true)).ok).toBe(true);
    const again = await prisma.recipeVersion.findUniqueOrThrow({ where: { id: v1 } });
    expect(again.archivedAt).toEqual(archived.archivedAt);

    expect((await setRecipeVersionArchived(v1, false)).ok).toBe(true);
    expect(await prisma.recipeVersion.findUniqueOrThrow({ where: { id: v1 } })).toMatchObject({
      archivedAt: null,
    });
  });

  it("refuses to archive the current version", async () => {
    const { v2 } = await twoVersions();
    expect(await setRecipeVersionArchived(v2, true)).toEqual({
      ok: false,
      code: "CURRENT_VERSION",
      message: "The current version can't be archived. Save a newer version first.",
    });
    expect((await prisma.recipeVersion.findUniqueOrThrow({ where: { id: v2 } })).archivedAt).toBe(
      null,
    );
    // Restoring the (unarchived) current version is a harmless no-op.
    expect((await setRecipeVersionArchived(v2, false)).ok).toBe(true);
  });

  it("archives a version on an archived cookie type", async () => {
    const { recipeId, v1 } = await twoVersions();
    unwrap(await setCookieTypeArchived(recipeId, true));
    expect((await setRecipeVersionArchived(v1, true)).ok).toBe(true);
  });

  it("reports an unknown version", async () => {
    expect(await setRecipeVersionArchived(randomUUID(), true)).toEqual({
      ok: false,
      code: "NOT_FOUND",
      message: "This recipe version no longer exists.",
    });
  });

  it("serialises archiving an old version with a concurrent save", async () => {
    // Archiving v1 and saving v3 from v2 at the same time: both take the cookie-type row lock,
    // so they run one after the other and both succeed.
    const { recipeId, v1, v2 } = await twoVersions();
    const [archivedV1, savedV3] = await Promise.all([
      setRecipeVersionArchived(v1, true),
      saveRecipeVersion(versionInput(recipeId, v2, lines("340")), admin.id),
    ]);
    expect(archivedV1.ok).toBe(true);
    expect(savedV3).toMatchObject({ ok: true, data: { versionNumber: 3 } });
    // Once v3 is current, v2 can be archived.
    expect((await setRecipeVersionArchived(v2, true)).ok).toBe(true);
  });
});
