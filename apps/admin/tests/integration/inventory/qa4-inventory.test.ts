// QA (M3/M4) independent integration tests against haru_test. Expected values are hand-computed
// from ARCHITECTURE §4.3–4.5. Tests marked "DEFECT" demonstrate a reported defect and are left
// failing on purpose until the owning engineer fixes the production code.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listIngredients, listPurchases } from "@/features/inventory/queries";
import {
  ingredientSchema,
  updateIngredientSchema,
  updatePurchaseOptionSchema,
} from "@/features/inventory/schemas";
import {
  consumeStock,
  createIngredient,
  recordPurchase,
  recordStockChange,
  reversePurchase,
  setPurchaseOptionArchived,
  updateIngredient,
  updatePurchaseOption,
} from "@/features/inventory/service";
import { db } from "@/lib/db";
import { Decimal } from "@haru/domain/decimal";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin } from "../../helpers/auth";
import {
  buy,
  changeStock,
  makeIngredient,
  makeOption,
  purchaseInput,
  stockChangeInput,
  stockOf,
} from "../../helpers/inventory";

const prisma = createTestPrisma();
let admin: { id: string };
/** Ingredients whose ledgers are broken on purpose by a DEFECT test; skipped by the final replay. */
const knownBroken = new Set<string>();

beforeAll(async () => {
  await prisma.$executeRaw`TRUNCATE ingredients, purchase_options, ingredient_purchases, stock_movements CASCADE`;
  admin = await newAdmin({ name: "QA Four" });
});
afterAll(async () => {
  // ARCH §8.3 / M4: the replay invariant must hold for every ingredient after the whole file
  // (this file never truncates between tests, so it covers everything the tests did).
  const all = await prisma.ingredient.findMany({ select: { id: true } });
  await expectReplays(all.map((i) => i.id).filter((id) => !knownBroken.has(id)));
  await db.$disconnect();
  await prisma.$disconnect();
});

const uniq = (name: string) => `${name} ${randomUUID().slice(0, 8)}`;

/** Σ qty_delta = stock_qty, stock_after is the running total, last WAC = ingredient WAC. */
async function expectReplays(ids: string[]) {
  for (const id of ids) {
    const ingredient = await prisma.ingredient.findUniqueOrThrow({
      where: { id },
      select: {
        stockQty: true,
        avgUnitCost: true,
        movements: {
          orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
          select: { qtyDelta: true, stockAfter: true, avgUnitCostAfter: true },
        },
      },
    });
    let running = new Decimal(0);
    for (const m of ingredient.movements) {
      running = running.plus(m.qtyDelta.toString());
      expect(running.toFixed(4), `running stock of ${id}`).toBe(m.stockAfter.toFixed(4));
      expect(running.isNegative(), `stock of ${id} went negative`).toBe(false);
    }
    expect(running.toFixed(4), `Σ qty_delta of ${id}`).toBe(ingredient.stockQty.toFixed(4));
    expect(ingredient.avgUnitCost?.toFixed(8) ?? null, `WAC of ${id}`).toBe(
      ingredient.movements.at(-1)?.avgUnitCostAfter.toFixed(8) ?? null,
    );
  }
}

const eggsInput = (name = uniq("Eggs")) => ({
  name,
  category: "EGG" as const,
  baseUnit: "PIECE" as const,
  gramsPerUnit: "50",
});

describe("qa4: hand-computed ledger for whole pieces", () => {
  it("opening 30 @ Rs 55 → buy a tray of 30 @ Rs 1,950 → waste 2 → reverse the purchase", async () => {
    const eggs = await makeIngredient(admin.id, eggsInput());
    await changeStock(admin.id, {
      ingredientId: eggs,
      kind: "OPENING",
      qty: "30",
      unit: "piece",
      unitCost: "55",
    });
    const tray = await makeOption(admin.id, eggs, {
      packSize: "30",
      packUnit: "piece",
      label: "Tray",
    });
    // No latest price yet: the first price needs no confirmation and becomes the latest price.
    const { purchaseId } = await buy(admin.id, {
      ingredientId: eggs,
      purchaseOptionId: tray,
      pricePerPack: "1950",
    });
    expect(await stockOf(prisma, eggs)).toEqual({
      stockQty: "60.0000",
      avgUnitCost: "60.00000000",
    });
    await changeStock(admin.id, {
      ingredientId: eggs,
      kind: "WASTE",
      qty: "2",
      unit: "piece",
      reason: "Cracked",
    });
    const reversed = await reversePurchase({ purchaseId, reason: "Wrong tray" }, admin.id);
    expect(reversed.ok).toBe(true);
    // 58 × 60 − 1,950 = 1,530 over 28 eggs = 54.642857142…
    expect(await stockOf(prisma, eggs)).toEqual({
      stockQty: "28.0000",
      avgUnitCost: "54.64285714",
    });

    const ledger = await prisma.stockMovement.findMany({
      where: { ingredientId: eggs },
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    });
    expect(
      ledger.map((m) => [
        m.type,
        m.qtyDelta.toFixed(4),
        m.unitCost.toFixed(8),
        m.valueDelta.toFixed(4),
        m.stockAfter.toFixed(4),
        m.avgUnitCostAfter.toFixed(8),
      ]),
    ).toEqual([
      ["OPENING", "30.0000", "55.00000000", "1650.0000", "30.0000", "55.00000000"],
      ["PURCHASE", "30.0000", "65.00000000", "1950.0000", "60.0000", "60.00000000"],
      ["WASTE", "-2.0000", "60.00000000", "-120.0000", "58.0000", "60.00000000"],
      ["REVERSAL", "-30.0000", "65.00000000", "-1950.0000", "28.0000", "54.64285714"],
    ]);
    const purchase = await prisma.ingredientPurchase.findUniqueOrThrow({
      where: { id: purchaseId },
    });
    expect([
      purchase.packSize.toFixed(4),
      purchase.packs,
      purchase.pricePerPack.toFixed(4),
      purchase.totalCost.toFixed(4),
      purchase.baseQty.toFixed(4),
      purchase.priceChanged,
    ]).toEqual(["30.0000", 1, "1950.0000", "1950.0000", "30.0000", false]);
  });

  it("kg packs: 3 × 1.5 kg @ Rs 1,234.56 → 4,500 g, total 3,703.68, unit cost 0.82304", async () => {
    const flour = await makeIngredient(admin.id, { name: uniq("Flour") });
    await buy(admin.id, {
      ingredientId: flour,
      newPackSize: "1.5",
      newPackUnit: "kg",
      packs: "3",
      pricePerPack: "1234.56",
    });
    const purchase = await prisma.ingredientPurchase.findFirstOrThrow({
      where: { ingredientId: flour },
    });
    expect([purchase.baseQty.toFixed(4), purchase.totalCost.toFixed(4)]).toEqual([
      "4500.0000",
      "3703.6800",
    ]);
    // 3,703.68 / 4,500 = 0.82304
    expect(await stockOf(prisma, flour)).toEqual({
      stockQty: "4500.0000",
      avgUnitCost: "0.82304000",
    });
  });
});

describe("qa4: concurrency (row locks keep stock ≥ 0 and the WAC exact)", () => {
  it("three parallel wastes of 40 g from 100 g: exactly two succeed, stock 20 g", async () => {
    const sugar = await makeIngredient(admin.id, { name: uniq("Sugar") });
    await changeStock(admin.id, {
      ingredientId: sugar,
      kind: "OPENING",
      qty: "100",
      unitCost: "2",
    });
    const results = await Promise.all(
      [1, 2, 3].map((n) =>
        recordStockChange(
          stockChangeInput({ ingredientId: sugar, kind: "WASTE", qty: "40", reason: `Spill ${n}` }),
          admin.id,
        ),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(results.filter((r) => !r.ok && r.code === "INSUFFICIENT_STOCK")).toHaveLength(1);
    expect(await stockOf(prisma, sugar)).toEqual({
      stockQty: "20.0000",
      avgUnitCost: "2.00000000",
    });
    await expectReplays([sugar]);
  });

  it("two parallel opening-stock submits with different keys: only one is recorded", async () => {
    const salt = await makeIngredient(admin.id, { name: uniq("Salt") });
    const results = await Promise.all(
      ["10", "20"].map((qty) =>
        recordStockChange(
          stockChangeInput({ ingredientId: salt, kind: "OPENING", qty, unitCost: "0.1" }),
          admin.id,
        ),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.code === "OPENING_NOT_ALLOWED")).toHaveLength(1);
    expect(await prisma.stockMovement.count({ where: { ingredientId: salt } })).toBe(1);
  });

  it("purchases and wastes in parallel: stock = 1,000 + 500 − 750 = 750 g, ledger replays", async () => {
    const cocoa = await makeIngredient(admin.id, { name: uniq("Cocoa") });
    await changeStock(admin.id, {
      ingredientId: cocoa,
      kind: "OPENING",
      qty: "1000",
      unitCost: "2",
    });
    const work = [
      ...Array.from({ length: 5 }, () =>
        recordPurchase(
          purchaseInput({ ingredientId: cocoa, newPackSize: "100", pricePerPack: "300" }),
          admin.id,
        ),
      ),
      ...Array.from({ length: 5 }, (_, n) =>
        recordStockChange(
          stockChangeInput({ ingredientId: cocoa, kind: "WASTE", qty: "150", reason: `W${n}` }),
          admin.id,
        ),
      ),
    ];
    const results = await Promise.all(work);
    expect(results.every((r) => r.ok)).toBe(true);
    expect((await stockOf(prisma, cocoa)).stockQty).toBe("750.0000");
    await expectReplays([cocoa]);
  });

  it("a confirmed new price and an unconfirmed old price in parallel never sneak a change past", async () => {
    const butter = await makeIngredient(admin.id, { name: uniq("Butter") });
    const option = await makeOption(admin.id, butter, { packSize: "500", latestPrice: "1000" });
    const [raised, old] = await Promise.all([
      recordPurchase(
        purchaseInput({
          ingredientId: butter,
          purchaseOptionId: option,
          pricePerPack: "1100",
          confirmPriceChange: true,
        }),
        admin.id,
      ),
      recordPurchase(
        purchaseInput({ ingredientId: butter, purchaseOptionId: option, pricePerPack: "1000" }),
        admin.id,
      ),
    ]);
    expect(raised.ok).toBe(true);
    // Either the old price went first (no change), or it came second and is now a change.
    if (!old.ok) expect(old.code).toBe("PRICE_CHANGE_UNCONFIRMED");
    const latest = await prisma.purchaseOption.findUniqueOrThrow({ where: { id: option } });
    expect(latest.latestPrice?.toFixed(2)).toBe("1100.00");
    const purchases = await prisma.ingredientPurchase.findMany({ where: { ingredientId: butter } });
    for (const p of purchases) {
      expect(p.priceChanged).toBe(p.pricePerPack.toFixed(2) === "1100.00");
    }
  });

  it("a base-unit change racing a purchase: if stock moved, the unit is still g", async () => {
    const milk = await makeIngredient(admin.id, { name: uniq("Milk powder") });
    const toMl = updateIngredientSchema.parse({
      ingredientId: milk,
      name: (await prisma.ingredient.findUniqueOrThrow({ where: { id: milk } })).name,
      category: "OTHER",
      baseUnit: "ML",
    });
    const { ingredientId, ...fields } = toMl;
    await Promise.all([
      updateIngredient(ingredientId, fields),
      recordPurchase(
        purchaseInput({ ingredientId: milk, newPackSize: "400", pricePerPack: "900" }),
        admin.id,
      ),
    ]);
    const row = await prisma.ingredient.findUniqueOrThrow({
      where: { id: milk },
      include: { _count: { select: { movements: true } } },
    });
    if (row._count.movements > 0) expect(row.baseUnit).toBe("G");
  });
});

describe("qa4: duplicate submissions", () => {
  it("a key whose first attempt failed (price not confirmed) can be retried once fixed", async () => {
    const butter = await makeIngredient(admin.id, { name: uniq("Butter") });
    const option = await makeOption(admin.id, butter, { packSize: "500", latestPrice: "1000" });
    const input = purchaseInput({
      ingredientId: butter,
      purchaseOptionId: option,
      pricePerPack: "1100",
    });
    expect(await recordPurchase(input, admin.id)).toMatchObject({
      ok: false,
      code: "PRICE_CHANGE_UNCONFIRMED",
    });
    expect(await prisma.ingredientPurchase.count({ where: { ingredientId: butter } })).toBe(0);
    const latest = await prisma.purchaseOption.findUniqueOrThrow({ where: { id: option } });
    expect(latest.latestPrice?.toFixed(2)).toBe("1000.00");

    const confirmed = { ...input, confirmPriceChange: true };
    const [a, b] = await Promise.all([
      recordPurchase(confirmed, admin.id),
      recordPurchase(confirmed, admin.id),
    ]);
    expect(a).toEqual(b);
    expect(await prisma.ingredientPurchase.count({ where: { ingredientId: butter } })).toBe(1);
    expect((await stockOf(prisma, butter)).stockQty).toBe("500.0000");
  });

  it("a waste replayed with the same key after more stock arrived still counts once", async () => {
    const nuts = await makeIngredient(admin.id, { name: uniq("Nuts") });
    await changeStock(admin.id, { ingredientId: nuts, kind: "OPENING", qty: "100", unitCost: "5" });
    const waste = stockChangeInput({ ingredientId: nuts, kind: "WASTE", qty: "30", reason: "Old" });
    const first = await recordStockChange(waste, admin.id);
    await buy(admin.id, { ingredientId: nuts, newPackSize: "100", pricePerPack: "500" });
    const again = await recordStockChange(waste, admin.id);
    expect(again).toEqual(first);
    expect((await stockOf(prisma, nuts)).stockQty).toBe("170.0000");
  });
});

describe("qa4: limits", () => {
  it("stock can't overflow Decimal(14,4): nothing is written", async () => {
    const big = await makeIngredient(admin.id, { name: uniq("Bulk") });
    await changeStock(admin.id, {
      ingredientId: big,
      kind: "OPENING",
      qty: "9999999999.9999",
      unitCost: "0",
    });
    const result = await recordStockChange(
      stockChangeInput({
        ingredientId: big,
        kind: "ADJUSTMENT_IN",
        qty: "1",
        unitCost: "0",
        reason: "Count",
      }),
      admin.id,
    );
    expect(result).toMatchObject({ ok: false, code: "TOO_LARGE" });
    expect(await prisma.stockMovement.count({ where: { ingredientId: big } })).toBe(1);
  });

  it("search treats % and _ literally", async () => {
    const tag = randomUUID().slice(0, 6);
    await makeIngredient(admin.id, { name: `Dark 70% chocolate ${tag}` });
    await makeIngredient(admin.id, { name: `Dark 700 chocolate ${tag}` });
    await makeIngredient(admin.id, { name: `Milk_powder ${tag}` });
    await makeIngredient(admin.id, { name: `Milk powder ${tag}` });
    const names = async (q: string) =>
      (await listIngredients({ q, archived: false })).map((row) => row.name);
    expect(await names(`70% chocolate ${tag}`)).toEqual([`Dark 70% chocolate ${tag}`]);
    expect(await names(`k_powder ${tag}`)).toEqual([`Milk_powder ${tag}`]);
  });
});

describe("qa4: DEFECTS (left failing on purpose)", () => {
  it("DEFECT: consumeStock with a scaled (5+ dp) quantity keeps the ledger replayable", async () => {
    // Baking (M8) will pass scaled quantities such as 300 × 840 / 651.5 = 386.79969…, which have
    // more than 4 dp. 100 − 33.33335: qty_delta is stored as −33.3334 but stock_after as 66.6667.
    const flour = await makeIngredient(admin.id, { name: uniq("Flour") });
    knownBroken.add(flour);
    await changeStock(admin.id, {
      ingredientId: flour,
      kind: "OPENING",
      qty: "100",
      unitCost: "1",
    });
    const result = await db.$transaction((tx) =>
      consumeStock(
        tx,
        [
          {
            ingredientId: flour,
            qty: new Decimal("33.33335"),
            idempotencyKey: `bake:${randomUUID()}`,
          },
        ],
        { sourceId: "qa4", adminId: admin.id },
      ),
    );
    expect(result.ok).toBe(true);
    await expectReplays([flour]);
  });

  it("DEFECT: consumeStock never leaves a fractional number of pieces in stock", async () => {
    // Plan §13 / D-01: eggs are stocked and deducted as whole pieces. inventory/service is the
    // only writer of stock, but it deducts 1.4 eggs if asked.
    const eggs = await makeIngredient(admin.id, eggsInput());
    await changeStock(admin.id, {
      ingredientId: eggs,
      kind: "OPENING",
      qty: "10",
      unit: "piece",
      unitCost: "60",
    });
    const attempt = db.$transaction((tx) =>
      consumeStock(
        tx,
        [{ ingredientId: eggs, qty: new Decimal("1.4"), idempotencyKey: `bake:${randomUUID()}` }],
        { sourceId: "qa4", adminId: admin.id },
      ),
    );
    await attempt.catch(() => null);
    expect(new Decimal((await stockOf(prisma, eggs)).stockQty).isInteger()).toBe(true);
  });

  it("DEFECT: a restored g pack size can't be bought after the base unit became pieces", async () => {
    // G ingredient with a 12.5 g option → archive it → switch to PIECE (allowed: no movements,
    // no active options) → restore the option → buy it: 12.5 pieces arrive in stock.
    const name = uniq("Quail eggs");
    const id = await makeIngredient(admin.id, { name });
    const option = await makeOption(admin.id, id, { packSize: "12.5", latestPrice: "100" });
    await setPurchaseOptionArchived(option, true);
    const switched = await updateIngredient(
      id,
      ingredientSchema.parse({ ...eggsInput(name), gramsPerUnit: "10" }),
    );
    expect(switched.ok).toBe(true);
    await setPurchaseOptionArchived(option, false);
    const result = await recordPurchase(
      purchaseInput({ ingredientId: id, purchaseOptionId: option, pricePerPack: "100" }),
      admin.id,
    );
    expect(result.ok).toBe(false);
    expect(new Decimal((await stockOf(prisma, id)).stockQty).isInteger()).toBe(true);
  });

  it.each(["ΟΔΟΣ honey", "İzmir figs"])(
    "DEFECT: a valid name (%s) is saved or refused cleanly, never a database error",
    async (name) => {
      const input = ingredientSchema.parse({
        name: `${name} ${randomUUID().slice(0, 4)}`,
        category: "OTHER",
        baseUnit: "G",
      });
      const result = await createIngredient(input, admin.id).catch((error: unknown) => ({
        ok: false as const,
        code: "THREW",
        message: String(error).slice(0, 200),
      }));
      expect(result.ok, JSON.stringify(result)).toBe(true);
    },
  );

  it("DEFECT (low): renaming a pack size doesn't rewrite the label shown in past purchases", async () => {
    // ARCH §4.3: "History never depends on the option's later values."
    const butter = await makeIngredient(admin.id, { name: uniq("Butter") });
    const option = await makeOption(admin.id, butter, {
      packSize: "500",
      latestPrice: "1000",
      label: "Anchor",
    });
    await buy(admin.id, { ingredientId: butter, purchaseOptionId: option, pricePerPack: "1000" });
    await updatePurchaseOption(
      updatePurchaseOptionSchema.parse({
        optionId: option,
        label: "Prima",
        packSize: "500",
        packUnit: "g",
        latestPrice: "1000",
      }),
    );
    expect((await listPurchases(butter))[0]?.optionLabel).toBe("Anchor");
  });
});
