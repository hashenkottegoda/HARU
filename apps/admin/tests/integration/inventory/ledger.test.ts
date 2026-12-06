// M4 required tests (ARCH §8.3): the append-only ledger, stock never below zero, opening stock,
// adjustments and waste, and the consumeStock/reverseMovements functions baking will call.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { G13 } from "../../helpers/golden";
import { listMovements } from "@/features/inventory/queries";
import { consumeStock, recordStockChange, reverseMovements } from "@/features/inventory/service";
import { db } from "@/lib/db";
import { Decimal } from "@haru/domain/decimal";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin } from "../../helpers/auth";
import {
  buy,
  changeStock,
  expectLedgerReplays,
  makeIngredient,
  makeOption,
  stockChangeInput,
  stockOf,
} from "../../helpers/inventory";

const prisma = createTestPrisma();
let admin: { id: string };
let flour: string;

beforeAll(async () => {
  admin = await newAdmin({ name: "Ledger Keeper" });
});
beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE ingredients, purchase_options, ingredient_purchases, stock_movements CASCADE`;
  flour = await makeIngredient(admin.id, { name: "Flour", category: "FLOUR_GRAIN" });
});
afterAll(async () => {
  await expectLedgerReplays(prisma);
  await db.$disconnect();
  await prisma.$disconnect();
});

describe("append-only ledger", () => {
  it("the database rejects UPDATE and DELETE on stock_movements and ingredient_purchases", async () => {
    await changeStock(admin.id, {
      ingredientId: flour,
      kind: "OPENING",
      qty: "1000",
      unitCost: "0.3",
    });
    await buy(admin.id, { ingredientId: flour, newPackSize: "1000", pricePerPack: "320" });
    await expect(prisma.$executeRaw`UPDATE stock_movements SET reason = 'edited'`).rejects.toThrow(
      /append-only: UPDATE/,
    );
    await expect(prisma.$executeRaw`DELETE FROM stock_movements`).rejects.toThrow(
      /append-only: DELETE/,
    );
    await expect(prisma.stockMovement.deleteMany()).rejects.toThrow(/append-only/);
    await expect(
      prisma.$executeRaw`UPDATE ingredient_purchases SET price_per_pack = 1`,
    ).rejects.toThrow(/append-only: UPDATE/);
    await expect(prisma.$executeRaw`DELETE FROM ingredient_purchases`).rejects.toThrow(
      /append-only: DELETE/,
    );
    expect(await prisma.stockMovement.count()).toBe(2);
  });

  it("the database rejects movements whose sign doesn't match the type, or that lack a reason", async () => {
    const base = {
      ingredientId: flour,
      unitCost: "1",
      valueDelta: "-1",
      stockAfter: "0",
      avgUnitCostAfter: "1",
      sourceType: "MANUAL" as const,
      createdById: admin.id,
    };
    await expect(
      prisma.stockMovement.create({
        data: { ...base, type: "PURCHASE", qtyDelta: "-1", idempotencyKey: randomUUID() },
      }),
    ).rejects.toThrow(/stock_movements_sign_check/);
    await expect(
      prisma.stockMovement.create({
        data: { ...base, type: "WASTE", qtyDelta: "-1", idempotencyKey: randomUUID() },
      }),
    ).rejects.toThrow(/stock_movements_reason_check/);
    await expect(
      prisma.stockMovement.create({
        data: {
          ...base,
          type: "WASTE",
          qtyDelta: "-1",
          stockAfter: "-1",
          reason: "x",
          idempotencyKey: randomUUID(),
        },
      }),
    ).rejects.toThrow(/stock_movements_amounts_check/);
  });

  it("the database rejects a purchase whose totals don't add up", async () => {
    await expect(
      prisma.ingredientPurchase.create({
        data: {
          ingredientId: flour,
          purchasedOn: new Date("2026-10-01"),
          packSize: "500",
          packs: 2,
          pricePerPack: "100",
          totalCost: "150",
          baseQty: "1000",
          idempotencyKey: randomUUID(),
          createdById: admin.id,
        },
      }),
    ).rejects.toThrow(/ingredient_purchases_amounts_check/);
  });
});

describe("opening stock, adjustments and waste", () => {
  it("opening stock is allowed only before any other movement", async () => {
    const first = await changeStock(admin.id, {
      ingredientId: flour,
      kind: "OPENING",
      qty: "2",
      unit: "kg",
      unitCost: "0.25",
    });
    const movement = await prisma.stockMovement.findUniqueOrThrow({
      where: { id: first.movementId },
    });
    expect(movement).toMatchObject({
      type: "OPENING",
      sourceType: "MANUAL",
      reason: "Opening stock",
    });
    expect(movement.valueDelta.toFixed(4)).toBe("500.0000");
    const again = await recordStockChange(
      stockChangeInput({ ingredientId: flour, kind: "OPENING", qty: "1", unitCost: "1" }),
      admin.id,
    );
    expect(again).toMatchObject({ ok: false, code: "OPENING_NOT_ALLOWED" });
  });

  it("a positive adjustment uses the given cost, else the WAC, else the latest price", async () => {
    const sugar = await makeIngredient(admin.id, { name: "Sugar" });
    const none = await recordStockChange(
      stockChangeInput({ ingredientId: sugar, kind: "ADJUSTMENT_IN", qty: "10", reason: "Found" }),
      admin.id,
    );
    expect(none).toMatchObject({
      ok: false,
      code: "NO_UNIT_COST",
      fieldErrors: { unitCost: expect.any(Array) },
    });
    await makeOption(admin.id, sugar, { packSize: "1000", latestPrice: "400" });
    await changeStock(admin.id, {
      ingredientId: sugar,
      kind: "ADJUSTMENT_IN",
      qty: "100",
      reason: "Found a bag",
    });
    expect(await stockOf(prisma, sugar)).toEqual({
      stockQty: "100.0000",
      avgUnitCost: "0.40000000",
    });
    await changeStock(admin.id, {
      ingredientId: sugar,
      kind: "ADJUSTMENT_IN",
      qty: "100",
      reason: "Count",
    });
    expect((await stockOf(prisma, sugar)).avgUnitCost).toBe("0.40000000");
    await changeStock(admin.id, {
      ingredientId: sugar,
      kind: "ADJUSTMENT_IN",
      qty: "200",
      unitCost: "0.6",
      reason: "Count",
    });
    expect(await stockOf(prisma, sugar)).toEqual({
      stockQty: "400.0000",
      avgUnitCost: "0.50000000",
    });
  });

  it("G-13: waste or an adjustment beyond the stock is refused and nothing is written", async () => {
    await changeStock(admin.id, {
      ingredientId: flour,
      kind: "OPENING",
      qty: G13.before.stockQty,
      unitCost: G13.before.avgUnitCost,
    });
    for (const kind of ["WASTE", "ADJUSTMENT_OUT"] as const) {
      const result = await recordStockChange(
        stockChangeInput({ ingredientId: flour, kind, qty: G13.consumeQty, reason: "x" }),
        admin.id,
      );
      expect(result).toEqual({
        ok: false,
        code: G13.code,
        message: "Only 100.0 g in stock. Stock can't go below 0.",
        fieldErrors: { qty: ["Only 100.0 g in stock. Stock can't go below 0."] },
      });
    }
    expect(await prisma.stockMovement.count()).toBe(1);
    expect((await stockOf(prisma, flour)).stockQty).toBe("100.0000");
  });

  it("taking out exactly the stock leaves 0 and keeps the WAC", async () => {
    await changeStock(admin.id, {
      ingredientId: flour,
      kind: "OPENING",
      qty: "100",
      unitCost: "0.3",
    });
    await changeStock(admin.id, {
      ingredientId: flour,
      kind: "WASTE",
      qty: "100",
      reason: "Weevils",
    });
    expect(await stockOf(prisma, flour)).toEqual({ stockQty: "0.0000", avgUnitCost: "0.30000000" });
  });

  it("stock can't be taken out before any has arrived", async () => {
    const result = await recordStockChange(
      stockChangeInput({ ingredientId: flour, kind: "WASTE", qty: "1", reason: "x" }),
      admin.id,
    );
    expect(result).toMatchObject({ ok: false, code: "INSUFFICIENT_STOCK" });
  });

  it("refuses a unit that doesn't match, and archived ingredients", async () => {
    expect(
      await recordStockChange(
        stockChangeInput({
          ingredientId: flour,
          kind: "OPENING",
          qty: "1",
          unit: "ml",
          unitCost: "1",
        }),
        admin.id,
      ),
    ).toMatchObject({ ok: false, code: "UNIT_MISMATCH" });
    await prisma.ingredient.update({ where: { id: flour }, data: { archivedAt: new Date() } });
    expect(
      await recordStockChange(
        stockChangeInput({ ingredientId: flour, kind: "OPENING", qty: "1", unitCost: "1" }),
        admin.id,
      ),
    ).toMatchObject({ ok: false, code: "ARCHIVED" });
  });

  it("whole pieces only for piece ingredients (schema), stored in the base unit", async () => {
    const eggs = await makeIngredient(admin.id, {
      name: "Eggs",
      category: "EGG",
      baseUnit: "PIECE",
      gramsPerUnit: "50",
    });
    expect(() =>
      stockChangeInput({
        ingredientId: eggs,
        kind: "OPENING",
        qty: "1.5",
        unit: "piece",
        unitCost: "60",
      }),
    ).toThrow();
    await changeStock(admin.id, {
      ingredientId: eggs,
      kind: "OPENING",
      qty: "30",
      unit: "piece",
      unitCost: "60",
    });
    expect(await stockOf(prisma, eggs)).toEqual({
      stockQty: "30.0000",
      avgUnitCost: "60.00000000",
    });
  });
});

describe("ledger listing", () => {
  it("pages newest first and filters by type and Colombo day", async () => {
    await changeStock(admin.id, {
      ingredientId: flour,
      kind: "OPENING",
      qty: "10000",
      unitCost: "0.3",
    });
    for (let i = 0; i < 30; i += 1) {
      await changeStock(admin.id, {
        ingredientId: flour,
        kind: "WASTE",
        qty: "1",
        reason: `Waste ${i}`,
      });
    }
    const first = await listMovements(flour, { page: 1 });
    expect(first).toMatchObject({ total: 31, page: 1, pageCount: 2 });
    expect(first.rows).toHaveLength(25);
    expect(first.rows[0]?.reason).toBe("Waste 29");
    const second = await listMovements(flour, { page: 2 });
    expect(second.rows.at(-1)?.type).toBe("OPENING");
    expect((await listMovements(flour, { page: 99 })).page).toBe(2);
    expect((await listMovements(flour, { type: "OPENING", page: 1 })).total).toBe(1);
    expect((await listMovements(flour, { from: "2999-01-01", page: 1 })).total).toBe(0);
    expect((await listMovements(flour, { to: "2000-01-01", page: 1 })).total).toBe(0);
  });
});

describe("consumeStock and reverseMovements (for baking)", () => {
  it("returns every shortage at once and writes nothing", async () => {
    const eggs = await makeIngredient(admin.id, {
      name: "Eggs",
      category: "EGG",
      baseUnit: "PIECE",
      gramsPerUnit: "50",
    });
    const sugar = await makeIngredient(admin.id, { name: "Sugar" });
    await changeStock(admin.id, {
      ingredientId: flour,
      kind: "OPENING",
      qty: "500",
      unitCost: "0.3",
    });
    await changeStock(admin.id, {
      ingredientId: eggs,
      kind: "OPENING",
      qty: "3",
      unit: "piece",
      unitCost: "60",
    });
    const result = await db.$transaction((tx) =>
      consumeStock(
        tx,
        [
          { ingredientId: flour, qty: new Decimal("300"), idempotencyKey: "bake:s:i1:flour" },
          { ingredientId: eggs, qty: new Decimal("2"), idempotencyKey: "bake:s:i1:eggs" },
          { ingredientId: eggs, qty: new Decimal("2"), idempotencyKey: "bake:s:i2:eggs" },
          { ingredientId: sugar, qty: new Decimal("50"), idempotencyKey: "bake:s:i2:sugar" },
        ],
        { sourceId: "s", adminId: admin.id },
      ),
    );
    expect(result).toEqual({
      ok: false,
      code: "INSUFFICIENT_STOCK",
      shortages: [
        { ingredientId: eggs, required: "4.0000", available: "3.0000", baseUnit: "PIECE" },
        { ingredientId: sugar, required: "50.0000", available: "0.0000", baseUnit: "G" },
      ],
    });
    expect(await prisma.stockMovement.count({ where: { type: "BAKING_CONSUMPTION" } })).toBe(0);
  });

  it("consumes at the WAC, then reverses at the original cost exactly once", async () => {
    await changeStock(admin.id, {
      ingredientId: flour,
      kind: "OPENING",
      qty: "1000",
      unitCost: "0.3",
    });
    const consumed = await db.$transaction((tx) =>
      consumeStock(
        tx,
        [{ ingredientId: flour, qty: new Decimal("250"), idempotencyKey: "bake:s1:i1:flour" }],
        {
          sourceId: "s1",
          adminId: admin.id,
        },
      ),
    );
    if (!consumed.ok) throw new Error("short");
    expect(consumed.movements).toEqual([
      {
        idempotencyKey: "bake:s1:i1:flour",
        movementId: expect.any(String),
        unitCost: "0.30000000",
        cost: "75.0000",
      },
    ]);
    expect((await stockOf(prisma, flour)).stockQty).toBe("750.0000");

    // The ledger key stops a second deduction for the same line.
    await expect(
      db.$transaction((tx) =>
        consumeStock(
          tx,
          [{ ingredientId: flour, qty: new Decimal("250"), idempotencyKey: "bake:s1:i1:flour" }],
          {
            sourceId: "s1",
            adminId: admin.id,
          },
        ),
      ),
    ).rejects.toThrow();
    expect((await stockOf(prisma, flour)).stockQty).toBe("750.0000");

    // A later purchase moves the WAC; the reversal still returns the stock at 0.30.
    await buy(admin.id, { ingredientId: flour, newPackSize: "750", pricePerPack: "450" });
    const movementId = consumed.movements[0]?.movementId ?? "";
    const reversals = await db.$transaction((tx) =>
      reverseMovements(tx, [movementId], {
        reason: "Session reversed",
        adminId: admin.id,
        sourceType: "BAKING_SESSION",
        sourceId: "s1",
      }),
    );
    const reversal = await prisma.stockMovement.findUniqueOrThrow({
      where: { id: reversals[0]?.reversalId ?? "" },
    });
    expect([
      reversal.type,
      reversal.qtyDelta.toFixed(4),
      reversal.unitCost.toFixed(8),
      reversal.reversesMovementId,
    ]).toEqual(["REVERSAL", "250.0000", "0.30000000", movementId]);
    expect(await stockOf(prisma, flour)).toEqual({
      stockQty: "1750.0000",
      avgUnitCost: "0.42857143",
    });

    await expect(
      db.$transaction((tx) =>
        reverseMovements(tx, [movementId], {
          reason: "Again",
          adminId: admin.id,
          sourceType: "BAKING_SESSION",
        }),
      ),
    ).rejects.toMatchObject({ code: "ALREADY_REVERSED" });
  });

  it("treats an ingredient without a cost basis as short", async () => {
    const result = await db.$transaction((tx) =>
      consumeStock(
        tx,
        [{ ingredientId: randomUUID(), qty: new Decimal("1"), idempotencyKey: "bake:x" }],
        { sourceId: "s", adminId: admin.id },
      ),
    );
    expect(result).toMatchObject({
      ok: false,
      shortages: [{ baseUnit: null, available: "0.0000" }],
    });
  });
});
