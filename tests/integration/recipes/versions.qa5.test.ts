// QA (M5, T5.1 + T5.2): independent probes of recipe versioning against plan §5/§13, ARCH §4.2,
// §4.7, §5.2, §6.4, D-05, D-31, D-34, D-37. Expected numbers are computed by hand in comments.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ingredientSchema } from "@/features/inventory/schemas";
import {
  recordPurchase,
  setIngredientArchived,
  updateIngredient,
} from "@/features/inventory/service";
import { createCookieType, saveRecipeVersion } from "@/features/recipes/service";
import { db } from "@/lib/db";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin } from "../../helpers/auth";
import { expectLedgerReplays, makeIngredient, purchaseInput } from "../../helpers/inventory";
import { cookieTypeInput, versionInput } from "../../helpers/recipes";

const prisma = createTestPrisma();
let admin: { id: string };
let flour: string;
let butter: string;
let milk: string;
let eggs: string;

type Result<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

function unwrap<T>(result: Result<T>) {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.data;
}

beforeAll(async () => {
  admin = await newAdmin({ name: "QA Recipes" });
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

/** G-10 typed with the kg/L helpers: 0.3 kg flour, 0.2 kg butter, 0.05 L milk, 2 eggs. */
function g10KgLines() {
  return [
    { ingredientId: flour, qty: "0.3", unit: "kg" as const },
    { ingredientId: butter, qty: "0.2", unit: "kg" as const },
    { ingredientId: milk, qty: "0.05", unit: "l" as const },
    { ingredientId: eggs, qty: "2", unit: "piece" as const },
  ];
}

async function versionRow(id: string) {
  return prisma.recipeVersion.findUniqueOrThrow({
    where: { id },
    include: { lines: { orderBy: { sortOrder: "asc" } } },
  });
}

/** Every column of a version and its lines, as text, straight from Postgres. */
async function rawVersion(id: string) {
  const version = await prisma.$queryRaw<{ row: string }[]>`
    SELECT to_jsonb(v)::text AS row FROM recipe_versions v WHERE id = ${id}`;
  const lines = await prisma.$queryRaw<{ row: string }[]>`
    SELECT to_jsonb(l)::text AS row FROM recipe_ingredients l
     WHERE recipe_version_id = ${id} ORDER BY sort_order`;
  return { version: version.map((r) => r.row), lines: lines.map((r) => r.row) };
}

describe("dough estimate snapshot (ARCH §4.7, G-10)", () => {
  it("reproduces G-10 = 651.5 g when typed in kg and L", async () => {
    // 300 + 200 + 50 × 1.03 (51.5) + 2 × 50 (100) = 651.5
    const saved = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const version = await versionRow(saved.versionId);
    expect(version.estimatedDoughG.toFixed(4)).toBe("651.5000");
    expect(version.lines.map((l) => l.qty.toFixed(4))).toEqual([
      "300.0000",
      "200.0000",
      "50.0000",
      "2.0000",
    ]);
    expect(version.lines.map((l) => l.sortOrder)).toEqual([0, 1, 2, 3]);
  });

  it("ignores a dough estimate smuggled in by the client", async () => {
    const input = cookieTypeInput(g10KgLines());
    const tampered = {
      ...input,
      version: { ...input.version, estimatedDoughG: "1.0000", versionNumber: 7 },
    };
    const saved = unwrap(await createCookieType(tampered, admin.id));
    expect(saved.versionNumber).toBe(1);
    expect((await versionRow(saved.versionId)).estimatedDoughG.toFixed(4)).toBe("651.5000");
  });

  it("rounds the sum once, not per line", async () => {
    // Three ml ingredients at 0.5 g/ml, 0.0001 ml each: 3 × 0.00005 = 0.00015 → 0.0002 (half-up).
    // Rounding each line first would give 3 × 0.0001 = 0.0003.
    const ids = [];
    for (const n of [1, 2, 3]) {
      ids.push(
        await makeIngredient(admin.id, {
          name: `Extract ${n}`,
          category: "FLAVOURING",
          baseUnit: "ML",
          gramsPerUnit: "0.5",
        }),
      );
    }
    const saved = unwrap(
      await createCookieType(
        cookieTypeInput(ids.map((ingredientId) => ({ ingredientId, qty: "0.0001", unit: "ml" }))),
        admin.id,
      ),
    );
    expect((await versionRow(saved.versionId)).estimatedDoughG.toFixed(4)).toBe("0.0002");
  });

  it("keeps the snapshot when the ingredient's grams per unit changes later", async () => {
    const v1 = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const before = await rawVersion(v1.versionId);
    unwrap(
      await updateIngredient(
        milk,
        ingredientSchema.parse({
          name: "Milk",
          category: "DAIRY_FAT",
          baseUnit: "ML",
          gramsPerUnit: "1.1",
        }),
      ),
    );
    expect(await rawVersion(v1.versionId)).toEqual(before);
    // A new save uses the new factor: 300 + 200 + 50 × 1.1 (55) + 100 = 655
    const v2 = unwrap(
      await saveRecipeVersion(versionInput(v1.recipeId, v1.versionId, g10KgLines()), admin.id),
    );
    expect((await versionRow(v2.versionId)).estimatedDoughG.toFixed(4)).toBe("655.0000");
  });

  it("accepts the largest quantity a line can hold", async () => {
    const saved = unwrap(
      await createCookieType(
        cookieTypeInput([{ ingredientId: flour, qty: "9999999999.9999", unit: "g" }]),
        admin.id,
      ),
    );
    expect((await versionRow(saved.versionId)).estimatedDoughG.toFixed(4)).toBe("9999999999.9999");
  });

  it("refuses a dough total beyond Decimal(14,4), writing nothing", async () => {
    // 9999999999.9999 + 0.0001 = 10000000000.0000 > column max
    const result = await createCookieType(
      cookieTypeInput([
        { ingredientId: flour, qty: "9999999999.9999", unit: "g" },
        { ingredientId: butter, qty: "0.0001", unit: "g" },
      ]),
      admin.id,
    );
    expect(result).toMatchObject({ ok: false, code: "TOO_LARGE" });
    // 1e9 eggs × 50 g = 5e10 g, also too large.
    const eggsResult = await createCookieType(
      cookieTypeInput([{ ingredientId: eggs, qty: "1000000000", unit: "piece" }]),
      admin.id,
    );
    expect(eggsResult).toMatchObject({ ok: false, code: "TOO_LARGE" });
    expect(await prisma.recipe.count()).toBe(0);
    expect(await prisma.recipeVersion.count()).toBe(0);
  });

  it("refuses a version whose base dough weight would be 0 (no measured weight)", async () => {
    // Lowest allowed grams per ml is 0.0001; 0.0001 ml × 0.0001 = 0.00000001 g → 0.0000 at 4 dp.
    // Base dough = estimate = 0, which later divides cost per gram and the scale factor
    // (ARCH §4.7, §4.8). Expected: refused with a field error, not stored.
    const feather = await makeIngredient(admin.id, {
      name: "Feather extract",
      category: "FLAVOURING",
      baseUnit: "ML",
      gramsPerUnit: "0.0001",
    });
    const result = await createCookieType(
      cookieTypeInput([{ ingredientId: feather, qty: "0.0001", unit: "ml" }]),
      admin.id,
    );
    expect(result.ok).toBe(false);
    expect(await prisma.recipeVersion.count({ where: { estimatedDoughG: 0 } })).toBe(0);
  });
});

describe("100 lines", () => {
  it("saves a 100-line recipe in order with the exact sum", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 100; i += 1) {
      ids.push(await makeIngredient(admin.id, { name: `Bulk ${i}`, category: "OTHER" }));
    }
    // qty i + 1 g → Σ = 100 × 101 / 2 = 5050 g
    const lines = ids.map((ingredientId, i) => ({
      ingredientId,
      qty: String(i + 1),
      unit: "g" as const,
    }));
    const v1 = unwrap(await createCookieType(cookieTypeInput(lines), admin.id));
    const row = await versionRow(v1.versionId);
    expect(row.lines).toHaveLength(100);
    expect(row.lines.map((l) => l.ingredientId)).toEqual(ids);
    expect(row.estimatedDoughG.toFixed(4)).toBe("5050.0000");
    const v2 = unwrap(
      await saveRecipeVersion(versionInput(v1.recipeId, v1.versionId, lines.reverse()), admin.id),
    );
    expect((await versionRow(v2.versionId)).lines[0]?.ingredientId).toBe(ids[99]);
  });
});

describe("versioning (ARCH §4.7, D-05)", () => {
  it("v1..v4 each stay byte-for-byte unchanged after later saves", async () => {
    const v1 = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const snapshots = new Map([[v1.versionId, await rawVersion(v1.versionId)]]);
    let current = v1;
    for (const change of [
      { measuredDoughG: "640" },
      { standardCookieWeightG: "45" },
      { expectedYield: "14", notes: "Chill 1 h" },
    ]) {
      const next = unwrap(
        await saveRecipeVersion(
          versionInput(v1.recipeId, current.versionId, g10KgLines(), change),
          admin.id,
        ),
      );
      expect(next.versionNumber).toBe(current.versionNumber + 1);
      snapshots.set(next.versionId, await rawVersion(next.versionId));
      current = next;
    }
    for (const [id, snapshot] of snapshots) expect(await rawVersion(id)).toEqual(snapshot);
    const recipe = await prisma.recipe.findUniqueOrThrow({ where: { id: v1.recipeId } });
    expect(recipe.currentVersionId).toBe(current.versionId);
    expect(current.versionNumber).toBe(4);
  });

  it("refuses a base version id that belongs to another cookie type", async () => {
    const a = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const b = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const result = await saveRecipeVersion(
      versionInput(a.recipeId, b.versionId, g10KgLines()),
      admin.id,
    );
    expect(result).toMatchObject({ ok: false, code: "STALE_VERSION" });
    expect(await prisma.recipeVersion.count({ where: { recipeId: a.recipeId } })).toBe(1);
    expect(await prisma.recipeVersion.count({ where: { recipeId: b.recipeId } })).toBe(1);
  });

  it("refuses an archived ingredient in a new version and keeps it in the old one", async () => {
    const v1 = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    await setIngredientArchived(eggs, true);
    const result = await saveRecipeVersion(
      versionInput(v1.recipeId, v1.versionId, g10KgLines()),
      admin.id,
    );
    expect(result).toMatchObject({ ok: false, code: "INVALID_LINES" });
    const create = await createCookieType(cookieTypeInput(g10KgLines()), admin.id);
    expect(create).toMatchObject({ ok: false, code: "INVALID_LINES" });
    expect((await versionRow(v1.versionId)).lines.map((l) => l.ingredientId)).toContain(eggs);
    // Without the archived line the save goes through as v2.
    const v2 = unwrap(
      await saveRecipeVersion(
        versionInput(v1.recipeId, v1.versionId, g10KgLines().slice(0, 3)),
        admin.id,
      ),
    );
    expect(v2.versionNumber).toBe(2);
  });
});

describe("idempotency keys (ARCH §6.4)", () => {
  it("a key already used for cookie type A is not answered with A when saving B", async () => {
    const a = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const b = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const aV1 = await prisma.recipeVersion.findUniqueOrThrow({ where: { id: a.versionId } });
    const result = await saveRecipeVersion(
      versionInput(b.recipeId, b.versionId, g10KgLines(), { idempotencyKey: aV1.idempotencyKey }),
      admin.id,
    );
    // Expected: refused (or at least not reported as a save of A). Answering with A's version
    // tells the caller B was saved when nothing was written.
    if (result.ok) expect(result.data.recipeId).toBe(b.recipeId);
  });

  it("a create replaying a key from another cookie type does not report success silently", async () => {
    const a = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const aV1 = await prisma.recipeVersion.findUniqueOrThrow({ where: { id: a.versionId } });
    const result = await createCookieType(
      cookieTypeInput(g10KgLines(), { name: "Brand new", idempotencyKey: aV1.idempotencyKey }),
      admin.id,
    );
    if (result.ok) {
      const created = await prisma.recipe.findFirst({ where: { name: "Brand new" } });
      expect(created, "createCookieType returned ok but no cookie type was created").not.toBeNull();
    }
  });

  it("five parallel saves of the same form produce exactly one version", async () => {
    const v1 = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const input = versionInput(v1.recipeId, v1.versionId, g10KgLines());
    const results = await Promise.all(
      Array.from({ length: 5 }, () => saveRecipeVersion(input, admin.id)),
    );
    const data = results.map(unwrap);
    expect(new Set(data.map((d) => d.versionId)).size).toBe(1);
    expect(data[0]?.versionNumber).toBe(2);
    expect(await prisma.recipeVersion.count()).toBe(2);
  });

  it("five parallel creates of the same form produce exactly one cookie type", async () => {
    const input = cookieTypeInput(g10KgLines());
    const results = await Promise.all(
      Array.from({ length: 5 }, () => createCookieType(input, admin.id)),
    );
    const data = results.map(unwrap);
    expect(new Set(data.map((d) => d.recipeId)).size).toBe(1);
    expect(await prisma.recipe.count()).toBe(1);
  });
});

describe("concurrency (D-08, D-37)", () => {
  it("six parallel edits of the same version: one v2, five STALE_VERSION, no duplicates", async () => {
    const v1 = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        saveRecipeVersion(versionInput(v1.recipeId, v1.versionId, g10KgLines()), admin.id),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.code === "STALE_VERSION")).toHaveLength(5);
    const numbers = await prisma.recipeVersion.findMany({
      where: { recipeId: v1.recipeId },
      orderBy: { versionNumber: "asc" },
      select: { versionNumber: true },
    });
    expect(numbers.map((n) => n.versionNumber)).toEqual([1, 2]);
  });

  it("parallel creates with the same name in different case: one wins, others DUPLICATE_NAME", async () => {
    const results = await Promise.all(
      ["Coffee Chip", "coffee chip", "COFFEE  CHIP", " Coffee Chip "].map((name) =>
        createCookieType(cookieTypeInput(g10KgLines(), { name }), admin.id),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.code === "DUPLICATE_NAME")).toHaveLength(3);
  });

  it("recipe saves, purchases and ingredient edits on shared ingredients never deadlock", async () => {
    const a = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const b = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const reversed = g10KgLines().reverse();
    const ops: Promise<Result<unknown>>[] = [];
    for (let round = 0; round < 3; round += 1) {
      ops.push(
        saveRecipeVersion(versionInput(a.recipeId, a.versionId, g10KgLines()), admin.id),
        saveRecipeVersion(versionInput(b.recipeId, b.versionId, reversed), admin.id),
        createCookieType(cookieTypeInput(reversed), admin.id),
        recordPurchase(
          purchaseInput({
            ingredientId: milk,
            newPackSize: "1000",
            newPackUnit: "ml",
            pricePerPack: "450",
          }),
          admin.id,
        ),
        recordPurchase(
          purchaseInput({ ingredientId: flour, newPackSize: "1000", pricePerPack: "300" }),
          admin.id,
        ),
        updateIngredient(
          flour,
          ingredientSchema.parse({
            name: "Flour",
            category: "FLOUR_GRAIN",
            baseUnit: "G",
            notes: `r${round}`,
          }),
        ),
      );
    }
    const settled = await Promise.allSettled(ops);
    const rejected = settled.filter((s) => s.status === "rejected");
    expect(rejected.map((s) => String((s as PromiseRejectedResult).reason))).toEqual([]);
    // Each cookie type gets exactly one v2 (the others are STALE).
    for (const recipeId of [a.recipeId, b.recipeId]) {
      expect(await prisma.recipeVersion.count({ where: { recipeId } })).toBe(2);
    }
    await expectLedgerReplays(prisma);
  });

  it("a base-unit change racing a saveRecipeVersion that adds the ingredient is consistent", async () => {
    const sugar = await makeIngredient(admin.id, { name: "Sugar", category: "SUGAR_SWEETENER" });
    const v1 = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const [saved, change] = await Promise.all([
      saveRecipeVersion(
        versionInput(v1.recipeId, v1.versionId, [
          ...g10KgLines(),
          { ingredientId: sugar, qty: "150", unit: "g" },
        ]),
        admin.id,
      ),
      updateIngredient(
        sugar,
        ingredientSchema.parse({ name: "Sugar", category: "SUGAR_SWEETENER", baseUnit: "ML" }),
      ),
    ]);
    const row = await prisma.ingredient.findUniqueOrThrow({ where: { id: sugar } });
    // Exactly one wins; the stored line's unit always matches the ingredient's unit.
    expect([saved.ok, change.ok].filter(Boolean)).toHaveLength(1);
    const lines = await prisma.recipeIngredient.count({ where: { ingredientId: sugar } });
    expect(row.baseUnit).toBe(lines > 0 ? "G" : "ML");
  });

  it("archiving an ingredient while a recipe save uses it never stores an archived line", async () => {
    const v1 = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const [saved] = await Promise.all([
      saveRecipeVersion(versionInput(v1.recipeId, v1.versionId, g10KgLines()), admin.id),
      setIngredientArchived(butter, true),
    ]);
    // setIngredientArchived doesn't lock, but its UPDATE waits on the save's FOR SHARE lock.
    // Either the save saw butter active (and committed first) or it refused it.
    if (saved.ok) {
      const v2 = await versionRow(saved.data.versionId);
      expect(v2.lines.map((l) => l.ingredientId)).toContain(butter);
    } else {
      expect(saved).toMatchObject({ code: "INVALID_LINES" });
    }
  });
});

describe("base unit lock (D-34, D-37)", () => {
  it("still locks the unit when only an archived, non-current version uses it", async () => {
    // v1 uses milk; v2 (current) drops it; v1 is then archived.
    const v1 = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const v2 = unwrap(
      await saveRecipeVersion(
        versionInput(
          v1.recipeId,
          v1.versionId,
          g10KgLines().filter((l) => l.ingredientId !== milk),
        ),
        admin.id,
      ),
    );
    expect(v2.versionNumber).toBe(2);
    await prisma.recipeVersion.update({
      where: { id: v1.versionId },
      data: { archivedAt: new Date() },
    });
    const result = await updateIngredient(
      milk,
      ingredientSchema.parse({ name: "Milk", category: "DAIRY_FAT", baseUnit: "G" }),
    );
    expect(result).toMatchObject({ ok: false, code: "BASE_UNIT_LOCKED" });
  });

  it("does not lock an ingredient no recipe uses (inventory behaviour unchanged)", async () => {
    unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const vanilla = await makeIngredient(admin.id, { name: "Vanilla", category: "FLAVOURING" });
    const result = await updateIngredient(
      vanilla,
      ingredientSchema.parse({ name: "Vanilla", category: "FLAVOURING", baseUnit: "ML" }),
    );
    expect(result.ok).toBe(true);
  });

  it("the trigger refuses a raw SQL unit change behind the service's back", async () => {
    unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    await expect(
      prisma.$executeRaw`UPDATE ingredients SET base_unit = 'G' WHERE id = ${milk}`,
    ).rejects.toThrow(/locked: recipes use it/);
    await expect(
      prisma.$executeRaw`UPDATE ingredients SET base_unit = 'G', grams_per_unit = 1 WHERE id = ${eggs}`,
    ).rejects.toThrow(/locked: recipes use it/);
  });
});

describe("database backstops (D-37)", () => {
  it("raw SQL can't edit a saved version's lines or snapshot", async () => {
    const v1 = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const id = v1.versionId;
    await expect(
      prisma.$executeRaw`UPDATE recipe_versions SET estimated_dough_g = 1 WHERE id = ${id}`,
    ).rejects.toThrow(/immutable/);
    await expect(
      prisma.$executeRaw`UPDATE recipe_versions SET idempotency_key = 'x' WHERE id = ${id}`,
    ).rejects.toThrow(/immutable/);
    await expect(
      prisma.$executeRaw`UPDATE recipe_versions SET recipe_id = recipe_id WHERE id = ${id}`,
    ).resolves.toBe(1); // a no-op UPDATE changes nothing and is harmless
    await expect(
      prisma.$executeRaw`UPDATE recipe_ingredients SET note = 'x' WHERE recipe_version_id = ${id}`,
    ).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`DELETE FROM recipe_versions WHERE id = ${id}`).rejects.toThrow(
      /immutable/,
    );
  });

  it("can't add a line to a version after it was saved (version n stays byte-for-byte)", async () => {
    // Plan §5 / ARCH §4.7: versions are immutable; D-37 says the database enforces it.
    const sugar = await makeIngredient(admin.id, { name: "Sugar", category: "SUGAR_SWEETENER" });
    const v1 = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    const before = await rawVersion(v1.versionId);
    await expect(
      prisma.recipeIngredient.create({
        data: { recipeVersionId: v1.versionId, ingredientId: sugar, qty: "100", sortOrder: 4 },
      }),
    ).rejects.toThrow();
    expect(await rawVersion(v1.versionId)).toEqual(before);
  });

  it("the current version can't be archived through the service path's table", async () => {
    const v1 = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    await expect(
      prisma.$executeRaw`UPDATE recipe_versions SET archived_at = now() WHERE id = ${v1.versionId}`,
    ).rejects.toThrow(/is current and can't be archived/);
  });
});

describe("Unicode names (D-31)", () => {
  it("treats NFD/NFC and accented upper/lower case as the same cookie type", async () => {
    unwrap(await createCookieType(cookieTypeInput(g10KgLines(), { name: "Café Crème" }), admin.id));
    for (const name of ["Café Crème", "CAFÉ CRÈME", "café  crème"]) {
      const result = await createCookieType(cookieTypeInput(g10KgLines(), { name }), admin.id);
      expect(result, name).toMatchObject({ ok: false, code: "DUPLICATE_NAME" });
    }
    const row = await prisma.recipe.findFirstOrThrow();
    expect(row.nameKey).toBe("café crème");
    expect(await prisma.recipe.count()).toBe(1);
  });

  it("stores a 100-character non-ASCII name and an emoji name", async () => {
    const long = "é".repeat(100);
    unwrap(await createCookieType(cookieTypeInput(g10KgLines(), { name: long }), admin.id));
    unwrap(
      await createCookieType(
        cookieTypeInput(g10KgLines(), { name: "\u{1F36A}".repeat(50) }),
        admin.id,
      ),
    );
    expect(await prisma.recipe.count()).toBe(2);
  });
});

describe("database backstop under concurrency (D-37)", () => {
  it("a raw line insert racing a raw base-unit change can't leave a line in the wrong unit", async () => {
    // Bypasses the service: the FK check only takes FOR KEY SHARE on the ingredient, which does
    // not conflict with the UPDATE's FOR NO KEY UPDATE, and the trigger can't see the
    // uncommitted line. Expected: one of the two is refused.
    const sugar = await makeIngredient(admin.id, { name: "Sugar", category: "SUGAR_SWEETENER" });
    const v1 = unwrap(await createCookieType(cookieTypeInput(g10KgLines()), admin.id));
    let unitChange: Promise<unknown> | undefined;
    const outcome = await prisma
      .$transaction(async (tx) => {
        await tx.$executeRaw`INSERT INTO recipe_ingredients (id, recipe_version_id, ingredient_id, qty, sort_order)
                             VALUES (${randomUUID()}, ${v1.versionId}, ${sugar}, 150.5, 9)`;
        // A second connection changes the unit while the line is uncommitted.
        unitChange = db.$executeRaw`UPDATE ingredients SET base_unit = 'PIECE', grams_per_unit = 4 WHERE id = ${sugar}`;
        await Promise.race([unitChange, new Promise((r) => setTimeout(r, 1500))]);
      })
      .then(
        () => "committed",
        (error: unknown) => String(error),
      );
    const unit = await unitChange?.then(
      () => "changed",
      (error: unknown) => String(error),
    );
    const sugarRow = await prisma.ingredient.findUniqueOrThrow({ where: { id: sugar } });
    const fractionalPieceLines = await prisma.recipeIngredient.count({
      where: { ingredientId: sugar, qty: { not: 150 } },
    });
    expect(
      { outcome, unit, baseUnit: sugarRow.baseUnit, fractionalPieceLines },
      "a PIECE ingredient ended up with a 150.5 recipe line",
    ).not.toMatchObject({ outcome: "committed", unit: "changed", baseUnit: "PIECE" });
  });
});
