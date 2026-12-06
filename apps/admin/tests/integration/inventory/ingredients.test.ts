// M3 required tests: create/update/archive, case-insensitive uniqueness, the base-unit lock,
// purchase options, and unauthenticated rejection, against the real haru_test database.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/features/inventory/actions";
import { getIngredient, getPurchaseOption, listIngredients } from "@/features/inventory/queries";
import {
  addPurchaseOptionSchema,
  ingredientSchema,
  updatePurchaseOptionSchema,
} from "@/features/inventory/schemas";
import {
  addPurchaseOption,
  createIngredient,
  setIngredientArchived,
  setPurchaseOptionArchived,
  updateIngredient,
  updatePurchaseOption,
} from "@/features/inventory/service";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin, redirectTarget, signIn, useCookie } from "../../helpers/auth";
import {
  buy,
  changeStock,
  expectLedgerReplays,
  makeIngredient,
  makeOption,
} from "../../helpers/inventory";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prisma = createTestPrisma();
let admin: { id: string; email: string };

beforeAll(async () => {
  admin = await newAdmin({ name: "Stock Keeper" });
});
afterAll(async () => {
  await expectLedgerReplays(prisma);
  await prisma.$disconnect();
});

const butter = { name: "Butter", category: "DAIRY_FAT", baseUnit: "G" } as const;

describe("ingredients", () => {
  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE ingredients, purchase_options, ingredient_purchases, stock_movements CASCADE`;
  });

  it("creates an ingredient with zero stock and no WAC", async () => {
    const result = await createIngredient(
      ingredientSchema.parse({ ...butter, lowStockThreshold: "500", supplier: "Keells" }),
      admin.id,
    );
    if (!result.ok) throw new Error(result.code);
    const row = await prisma.ingredient.findUniqueOrThrow({
      where: { id: result.data.ingredientId },
    });
    expect(row).toMatchObject({
      name: "Butter",
      nameKey: "butter",
      baseUnit: "G",
      supplier: "Keells",
      createdById: admin.id,
    });
    expect(row.stockQty.toFixed(4)).toBe("0.0000");
    expect(row.avgUnitCost).toBeNull();
    expect(row.gramsPerUnit.toFixed(4)).toBe("1.0000");
    expect(row.lowStockThreshold.toFixed(4)).toBe("500.0000");
  });

  it("rejects a duplicate name regardless of case and spacing, with a field error", async () => {
    await createIngredient(ingredientSchema.parse(butter), admin.id);
    for (const name of ["butter", "BUTTER", "  Butter  "]) {
      const result = await createIngredient(ingredientSchema.parse({ ...butter, name }), admin.id);
      expect(result).toEqual({
        ok: false,
        code: "DUPLICATE_NAME",
        message: "An ingredient with this name already exists.",
        fieldErrors: { name: ["An ingredient with this name already exists."] },
      });
    }
    expect(await prisma.ingredient.count()).toBe(1);
  });

  it("rejects renaming to another ingredient's name", async () => {
    await makeIngredient(admin.id, { name: "Sugar" });
    const id = await makeIngredient(admin.id, { name: "Brown sugar" });
    const result = await updateIngredient(id, ingredientSchema.parse({ ...butter, name: "SUGAR" }));
    expect(result).toMatchObject({
      ok: false,
      code: "DUPLICATE_NAME",
      fieldErrors: { name: expect.any(Array) },
    });
  });

  it("the database also enforces the name key and the g = 1 rule", async () => {
    const id = await makeIngredient(admin.id, butter);
    // The key is always Postgres' lower(name): a trigger overrides whatever is written.
    await prisma.$executeRaw`UPDATE ingredients SET name_key = 'other' WHERE id = ${id}`;
    expect((await prisma.ingredient.findUniqueOrThrow({ where: { id } })).nameKey).toBe("butter");
    await expect(
      prisma.$executeRaw`UPDATE ingredients SET grams_per_unit = 2 WHERE id = ${id}`,
    ).rejects.toThrow(/ingredients_grams_per_unit_check/);
    await expect(
      prisma.$executeRaw`UPDATE ingredients SET stock_qty = -1 WHERE id = ${id}`,
    ).rejects.toThrow(/ingredients_stock_qty_check/);
  });

  it("updates the definition but never stock or WAC", async () => {
    const id = await makeIngredient(admin.id, { ...butter, lowStockThreshold: "100" });
    const result = await updateIngredient(
      id,
      ingredientSchema.parse({
        ...butter,
        name: "Salted butter",
        lowStockThreshold: "250",
        notes: "Fridge",
      }),
    );
    expect(result).toEqual({ ok: true, data: { ingredientId: id } });
    const detail = await getIngredient(id);
    expect(detail).toMatchObject({
      name: "Salted butter",
      lowStockThreshold: "250",
      notes: "Fridge",
      stockQty: "0",
    });
  });

  it("changes the base unit while nothing has been recorded", async () => {
    const id = await makeIngredient(admin.id, { name: "Vanilla", baseUnit: "G" });
    const result = await updateIngredient(
      id,
      ingredientSchema.parse({ name: "Vanilla", category: "FLAVOURING", baseUnit: "ML" }),
    );
    expect(result.ok).toBe(true);
    expect((await getIngredient(id))?.baseUnit).toBe("ML");
  });

  it("locks the base unit once a stock movement exists (server and database)", async () => {
    const id = await makeIngredient(admin.id, { name: "Flour" });
    await changeStock(admin.id, {
      ingredientId: id,
      kind: "OPENING",
      qty: "1000",
      unitCost: "0.3",
    });
    const result = await updateIngredient(
      id,
      ingredientSchema.parse({ name: "Flour", category: "OTHER", baseUnit: "ML" }),
    );
    expect(result).toEqual({
      ok: false,
      code: "BASE_UNIT_LOCKED",
      message: "The base unit can't change once stock has been recorded.",
      fieldErrors: { baseUnit: ["The base unit can't change once stock has been recorded."] },
    });
    expect((await getIngredient(id))?.baseUnit).toBe("G");
    await expect(
      prisma.$executeRaw`UPDATE ingredients SET base_unit = 'ML' WHERE id = ${id}`,
    ).rejects.toThrow(/locked/);
    // Other fields can still change.
    const rename = await updateIngredient(
      id,
      ingredientSchema.parse({ name: "Plain flour", category: "FLOUR_GRAIN", baseUnit: "G" }),
    );
    expect(rename.ok).toBe(true);
  });

  it("asks for pack sizes to be archived before the base unit changes", async () => {
    const id = await makeIngredient(admin.id, { name: "Milk", baseUnit: "ML" });
    const optionId = await makeOption(admin.id, id, { packSize: "1", packUnit: "l" });
    const toPieces = ingredientSchema.parse({
      name: "Milk",
      category: "DAIRY_FAT",
      baseUnit: "PIECE",
      gramsPerUnit: "1000",
    });
    expect(await updateIngredient(id, toPieces)).toMatchObject({
      ok: false,
      code: "BASE_UNIT_HAS_OPTIONS",
    });
    await setPurchaseOptionArchived(optionId, true);
    expect((await updateIngredient(id, toPieces)).ok).toBe(true);
  });

  it("returns NOT_FOUND for an unknown ingredient", async () => {
    expect(await updateIngredient(randomUUID(), ingredientSchema.parse(butter))).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(await setIngredientArchived(randomUUID(), true)).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    });
  });

  it("archives and restores; archived ingredients are hidden unless asked for", async () => {
    const id = await makeIngredient(admin.id, { name: "Raisins" });
    await makeIngredient(admin.id, { name: "Almonds", category: "NUT_FRUIT" });
    expect((await setIngredientArchived(id, true)).ok).toBe(true);
    expect((await listIngredients({ archived: false })).map((r) => r.name)).toEqual(["Almonds"]);
    expect((await listIngredients({ archived: true })).map((r) => [r.name, r.archived])).toEqual([
      ["Almonds", false],
      ["Raisins", true],
    ]);
    await setIngredientArchived(id, false);
    expect((await listIngredients({ archived: false })).map((r) => r.name)).toEqual([
      "Almonds",
      "Raisins",
    ]);
    // Never deleted.
    expect(await prisma.ingredient.count()).toBe(2);
  });

  it("an ingredient with stock can't be deleted, even directly", async () => {
    const id = await makeIngredient(admin.id, { name: "Cocoa" });
    await changeStock(admin.id, { ingredientId: id, kind: "OPENING", qty: "10", unitCost: "1" });
    await expect(prisma.ingredient.delete({ where: { id } })).rejects.toThrow();
  });

  it("searches by name and filters by category", async () => {
    await makeIngredient(admin.id, { name: "Dark chocolate", category: "CHOCOLATE" });
    await makeIngredient(admin.id, { name: "Milk chocolate", category: "CHOCOLATE" });
    await makeIngredient(admin.id, { name: "Milk", category: "DAIRY_FAT", baseUnit: "ML" });
    expect((await listIngredients({ q: "MILK", archived: false })).map((r) => r.name)).toEqual([
      "Milk",
      "Milk chocolate",
    ]);
    expect(
      (await listIngredients({ category: "CHOCOLATE", archived: false })).map((r) => r.name),
    ).toEqual(["Dark chocolate", "Milk chocolate"]);
    // LIKE wildcards in the search are literal text.
    expect(await listIngredients({ q: "%", archived: false })).toEqual([]);
    expect(await listIngredients({ q: "_", archived: false })).toEqual([]);
    expect(await listIngredients({ q: "\\", archived: false })).toEqual([]);
  });

  it("flags low stock at or below a positive threshold", async () => {
    const low = await makeIngredient(admin.id, {
      name: "Eggs",
      category: "EGG",
      baseUnit: "PIECE",
      gramsPerUnit: "50",
      lowStockThreshold: "12",
    });
    const fine = await makeIngredient(admin.id, { name: "Sugar", lowStockThreshold: "100" });
    await makeIngredient(admin.id, { name: "Salt" });
    await changeStock(admin.id, {
      ingredientId: low,
      kind: "OPENING",
      qty: "12",
      unit: "piece",
      unitCost: "60",
    });
    await changeStock(admin.id, {
      ingredientId: fine,
      kind: "OPENING",
      qty: "1",
      unit: "kg",
      unitCost: "0.4",
    });
    const rows = await listIngredients({ archived: false });
    expect(rows.map((r) => [r.name, r.isLow])).toEqual([
      ["Eggs", true],
      ["Salt", false],
      ["Sugar", false],
    ]);
    expect(rows[0]).toMatchObject({ stockQty: "12", avgUnitCost: "60", value: "720.0000" });
  });

  it("query results contain only plain values (no Decimal objects cross to the client)", async () => {
    const id = await makeIngredient(admin.id, { name: "Butter" });
    await makeOption(admin.id, id, { packSize: "500", latestPrice: "1100" });
    const detail = await getIngredient(id);
    expect(JSON.parse(JSON.stringify(detail))).toEqual(detail);
    expect(JSON.parse(JSON.stringify(await listIngredients({ archived: false })))).toEqual(
      await listIngredients({ archived: false }),
    );
  });
});

describe("purchase options", () => {
  let ingredientId: string;

  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE ingredients, purchase_options, ingredient_purchases, stock_movements CASCADE`;
    ingredientId = await makeIngredient(admin.id, { name: "Butter" });
  });

  it("adds several pack sizes, converting kg to g", async () => {
    await makeOption(admin.id, ingredientId, {
      packSize: "500",
      latestPrice: "1100",
      label: "Anchor",
    });
    await makeOption(admin.id, ingredientId, {
      packSize: "1",
      packUnit: "kg",
      latestPrice: "2100",
    });
    const detail = await getIngredient(ingredientId);
    expect(detail?.options.map((o) => [o.label, o.packSize, o.latestPrice])).toEqual([
      ["Anchor", "500", "1100"],
      ["", "1000", "2100"],
    ]);
    expect(detail?.options.every((o) => o.latestPriceAt !== null)).toBe(true);
    // The estimate falls back to the cheapest latest price per gram (G-15 rule).
    expect(detail?.estimate).toEqual({ unitCost: "2.10000000", source: "LATEST_PRICE" });
  });

  it("rejects a duplicate size + label and a unit that doesn't match the base unit", async () => {
    await makeOption(admin.id, ingredientId, { packSize: "500" });
    const duplicate = await addPurchaseOption(
      addPurchaseOptionSchema.parse({ ingredientId, packSize: "0.5", packUnit: "kg" }),
      admin.id,
    );
    expect(duplicate).toMatchObject({
      ok: false,
      code: "DUPLICATE_OPTION",
      fieldErrors: { packSize: expect.any(Array) },
    });
    const wrongUnit = await addPurchaseOption(
      addPurchaseOptionSchema.parse({ ingredientId, packSize: "1", packUnit: "l" }),
      admin.id,
    );
    expect(wrongUnit).toMatchObject({
      ok: false,
      code: "UNIT_MISMATCH",
      fieldErrors: { packUnit: expect.any(Array) },
    });
    // The same size with a different label is a different option.
    expect(
      (
        await addPurchaseOption(
          addPurchaseOptionSchema.parse({
            ingredientId,
            packSize: "500",
            packUnit: "g",
            label: "Astra",
          }),
          admin.id,
        )
      ).ok,
    ).toBe(true);
  });

  it("refuses options on archived or unknown ingredients", async () => {
    await setIngredientArchived(ingredientId, true);
    expect(
      await addPurchaseOption(
        addPurchaseOptionSchema.parse({ ingredientId, packSize: "1", packUnit: "g" }),
        admin.id,
      ),
    ).toMatchObject({
      ok: false,
      code: "ARCHIVED",
    });
    expect(
      await addPurchaseOption(
        addPurchaseOptionSchema.parse({ ingredientId: randomUUID(), packSize: "1", packUnit: "g" }),
        admin.id,
      ),
    ).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });

  it("edits an option; the price date moves only when the price changes", async () => {
    const optionId = await makeOption(admin.id, ingredientId, {
      packSize: "500",
      latestPrice: "1100",
    });
    const before = await getPurchaseOption(optionId);
    await updatePurchaseOption(
      updatePurchaseOptionSchema.parse({
        optionId,
        packSize: "500",
        packUnit: "g",
        latestPrice: "1100",
        label: "Anchor",
      }),
    );
    const relabelled = await getPurchaseOption(optionId);
    expect(relabelled).toMatchObject({
      label: "Anchor",
      latestPrice: "1100",
      latestPriceAt: before?.latestPriceAt,
    });
    await updatePurchaseOption(
      updatePurchaseOptionSchema.parse({
        optionId,
        packSize: "500",
        packUnit: "g",
        latestPrice: "1150",
      }),
    );
    expect((await getPurchaseOption(optionId))?.latestPrice).toBe("1150");
    await updatePurchaseOption(
      updatePurchaseOptionSchema.parse({ optionId, packSize: "500", packUnit: "g" }),
    );
    expect(await getPurchaseOption(optionId)).toMatchObject({
      latestPrice: null,
      latestPriceAt: null,
    });
  });

  it("editing or archiving an option never changes past purchases", async () => {
    const optionId = await makeOption(admin.id, ingredientId, {
      packSize: "500",
      latestPrice: "1100",
    });
    const { purchaseId } = await buy(admin.id, {
      ingredientId,
      purchaseOptionId: optionId,
      packs: "2",
      pricePerPack: "1100",
    });
    await updatePurchaseOption(
      updatePurchaseOptionSchema.parse({
        optionId,
        packSize: "250",
        packUnit: "g",
        latestPrice: "600",
      }),
    );
    await setPurchaseOptionArchived(optionId, true);
    const purchase = await prisma.ingredientPurchase.findUniqueOrThrow({
      where: { id: purchaseId },
    });
    expect([
      purchase.packSize.toFixed(4),
      purchase.pricePerPack.toFixed(4),
      purchase.totalCost.toFixed(4),
    ]).toEqual(["500.0000", "1100.0000", "2200.0000"]);
    expect((await getIngredient(ingredientId))?.options[0]).toMatchObject({
      archived: true,
      packSize: "250",
    });
  });

  it("an archived pack size can't be edited until restored", async () => {
    const optionId = await makeOption(admin.id, ingredientId, { packSize: "500" });
    await setPurchaseOptionArchived(optionId, true);
    const edit = updatePurchaseOptionSchema.parse({ optionId, packSize: "250", packUnit: "g" });
    expect(await updatePurchaseOption(edit)).toMatchObject({ ok: false, code: "ARCHIVED" });
    await setPurchaseOptionArchived(optionId, false);
    expect((await updatePurchaseOption(edit)).ok).toBe(true);
  });

  it("returns UNKNOWN_OPTION for a missing option", async () => {
    expect(await setPurchaseOptionArchived(randomUUID(), true)).toMatchObject({
      ok: false,
      code: "UNKNOWN_OPTION",
    });
    expect(
      await updatePurchaseOption(
        updatePurchaseOptionSchema.parse({ optionId: randomUUID(), packSize: "1", packUnit: "g" }),
      ),
    ).toMatchObject({ ok: false, code: "UNKNOWN_OPTION" });
  });

  it("the database rejects non-positive pack sizes", async () => {
    const optionId = await makeOption(admin.id, ingredientId, { packSize: "500" });
    await expect(
      prisma.$executeRaw`UPDATE purchase_options SET pack_size = 0 WHERE id = ${optionId}`,
    ).rejects.toThrow(/purchase_options_pack_size_check/);
  });
});

describe("inventory actions", () => {
  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE ingredients, purchase_options, ingredient_purchases, stock_movements CASCADE`;
  });

  it("create → edit → add option → archive through the Server Actions", async () => {
    useCookie(await signIn(admin.email));
    const created = await actions.createIngredient({
      name: "Eggs",
      category: "EGG",
      baseUnit: "PIECE",
      gramsPerUnit: "50",
    });
    if (!created.ok) throw new Error(created.code);
    const { ingredientId } = created.data;
    expect(
      await actions.updateIngredient({
        ingredientId,
        name: "Eggs",
        category: "EGG",
        baseUnit: "PIECE",
        gramsPerUnit: "52",
        lowStockThreshold: "10",
      }),
    ).toEqual({ ok: true, data: { ingredientId } });
    expect(
      (
        await actions.addPurchaseOption({
          ingredientId,
          packSize: "10",
          packUnit: "piece",
          latestPrice: "600",
        })
      ).ok,
    ).toBe(true);
    expect(await actions.archiveIngredient({ ingredientId, archived: true })).toEqual({
      ok: true,
      data: { ingredientId },
    });
    expect(await getIngredient(ingredientId)).toMatchObject({
      gramsPerUnit: "52",
      lowStockThreshold: "10",
      archived: true,
    });
  });

  it("returns field errors from the schema", async () => {
    useCookie(await signIn(admin.email));
    const result = await actions.createIngredient({
      name: "Eggs",
      category: "EGG",
      baseUnit: "PIECE",
    });
    expect(result).toMatchObject({
      ok: false,
      code: "VALIDATION",
      fieldErrors: { gramsPerUnit: expect.any(Array) },
    });
  });

  it("refuses every call without a session and writes nothing", async () => {
    const id = await makeIngredient(admin.id, { name: "Flour" });
    const optionId = await makeOption(admin.id, id, { packSize: "1000", latestPrice: "300" });
    useCookie(null);
    const calls: (() => Promise<unknown>)[] = [
      () => actions.createIngredient({ name: "Sugar", category: "OTHER", baseUnit: "G" }),
      () =>
        actions.updateIngredient({
          ingredientId: id,
          name: "Renamed",
          category: "OTHER",
          baseUnit: "G",
        }),
      () => actions.archiveIngredient({ ingredientId: id, archived: true }),
      () => actions.addPurchaseOption({ ingredientId: id, packSize: "500", packUnit: "g" }),
      () => actions.updatePurchaseOption({ optionId, packSize: "2000", packUnit: "g" }),
      () => actions.archivePurchaseOption({ optionId, archived: true }),
      () =>
        actions.recordPurchase({
          idempotencyKey: randomUUID(),
          ingredientId: id,
          purchaseOptionId: optionId,
          packs: "1",
          pricePerPack: "300",
          purchasedOn: "2026-10-01",
        }),
      () =>
        actions.recordStockChange({
          idempotencyKey: randomUUID(),
          ingredientId: id,
          kind: "OPENING",
          qty: "1",
          unit: "g",
          unitCost: "1",
        }),
    ];
    for (const call of calls) {
      const error = await call().then(
        () => null,
        (e: unknown) => e,
      );
      expect(redirectTarget(error)).toBe("/login");
    }
    expect(await getIngredient(id)).toMatchObject({
      name: "Flour",
      archived: false,
      stockQty: "0",
    });
    expect(await prisma.ingredient.count()).toBe(1);
    expect(await prisma.purchaseOption.count()).toBe(1);
    expect(await prisma.stockMovement.count()).toBe(0);
    expect(await prisma.ingredientPurchase.count()).toBe(0);
  });
});
