// M4 required tests (ARCH §8.3): purchases update stock, WAC and the ledger in one transaction;
// price changes need confirmation; double submits and concurrent purchases are safe; reversals.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { G04, G05, G12 } from "../../helpers/golden";
import * as actions from "@/features/inventory/actions";
import { listPurchases } from "@/features/inventory/queries";
import { recordPurchase, recordStockChange, reversePurchase } from "@/features/inventory/service";
import { Decimal } from "@haru/domain/decimal";
import { formatLKR } from "@haru/domain/money";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin, signIn, useCookie } from "../../helpers/auth";
import {
  buy,
  changeStock,
  expectLedgerReplays,
  makeIngredient,
  makeOption,
  purchaseInput,
  stockChangeInput,
  stockOf,
} from "../../helpers/inventory";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prisma = createTestPrisma();
let admin: { id: string; email: string };
let butter: string;

beforeAll(async () => {
  admin = await newAdmin({ name: "Buyer" });
});
beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE ingredients, purchase_options, ingredient_purchases, stock_movements CASCADE`;
  butter = await makeIngredient(admin.id, { name: "Butter", category: "DAIRY_FAT" });
});
afterAll(async () => {
  await expectLedgerReplays(prisma);
  await prisma.$disconnect();
});

async function movements(ingredientId: string) {
  return prisma.stockMovement.findMany({
    where: { ingredientId },
    orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
  });
}

describe("recording a purchase", () => {
  it("G-04/G-05 end to end: opening stock, a purchase, then waste", async () => {
    await changeStock(admin.id, {
      ingredientId: butter,
      kind: "OPENING",
      qty: G04.before.stockQty,
      unitCost: G04.before.avgUnitCost,
    });
    const optionId = await makeOption(admin.id, butter, {
      packSize: G04.purchase.packSize,
      latestPrice: G04.purchase.pricePerPack,
    });
    const { purchaseId } = await buy(admin.id, {
      ingredientId: butter,
      purchaseOptionId: optionId,
      packs: String(G04.purchase.packs),
      pricePerPack: G04.purchase.pricePerPack,
    });
    expect(await stockOf(prisma, butter)).toEqual({
      stockQty: "1500.0000",
      avgUnitCost: G04.wacAfter,
    });
    const purchase = await prisma.ingredientPurchase.findUniqueOrThrow({
      where: { id: purchaseId },
    });
    expect(formatLKR(purchase.totalCost.toString())).toBe(G04.purchaseTotal);
    expect(purchase).toMatchObject({
      packs: 2,
      priceChanged: false,
      purchaseOptionId: optionId,
      createdById: admin.id,
    });
    expect(purchase.baseQty.toFixed(4)).toBe("1000.0000");

    await changeStock(admin.id, {
      ingredientId: butter,
      kind: "WASTE",
      qty: G05.consumeQty,
      reason: "Melted",
    });
    const ledger = await movements(butter);
    expect(
      ledger.map((m) => [
        m.type,
        m.qtyDelta.toFixed(4),
        m.stockAfter.toFixed(4),
        m.avgUnitCostAfter.toFixed(8),
      ]),
    ).toEqual([
      ["OPENING", "500.0000", "500.0000", "2.00000000"],
      ["PURCHASE", "1000.0000", "1500.0000", G04.wacAfter],
      ["WASTE", "-300.0000", G05.stockAfter + ".0000", G05.wacAfter],
    ]);
    expect(formatLKR(ledger[2]?.valueDelta.negated().toString() ?? "")).toBe(G05.cost);
    expect(ledger[1]).toMatchObject({
      sourceType: "PURCHASE",
      sourceId: purchaseId,
      idempotencyKey: `purchase:${purchaseId}`,
    });
  });

  it("G-12: a purchase into zero stock ignores a stale WAC", async () => {
    await changeStock(admin.id, {
      ingredientId: butter,
      kind: "OPENING",
      qty: "100",
      unitCost: G12.before.avgUnitCost,
    });
    await changeStock(admin.id, {
      ingredientId: butter,
      kind: "ADJUSTMENT_OUT",
      qty: "100",
      reason: "Count",
    });
    expect(await stockOf(prisma, butter)).toEqual({
      stockQty: "0.0000",
      avgUnitCost: "1.80000000",
    });
    await buy(admin.id, {
      ingredientId: butter,
      newPackSize: G12.purchase.packSize,
      pricePerPack: G12.purchase.pricePerPack,
    });
    expect((await stockOf(prisma, butter)).avgUnitCost).toBe("2.10000000");
  });

  it("a price change must be confirmed; only then does the option's latest price move", async () => {
    const optionId = await makeOption(admin.id, butter, { packSize: "500", latestPrice: "1100" });
    const unconfirmed = await recordPurchase(
      purchaseInput({ ingredientId: butter, purchaseOptionId: optionId, pricePerPack: "1150" }),
      admin.id,
    );
    expect(unconfirmed).toEqual({
      ok: false,
      code: "PRICE_CHANGE_UNCONFIRMED",
      message:
        "The price changed from Rs. 1,100.00 to Rs. 1,150.00. Tick the box to confirm the new price.",
      fieldErrors: {
        confirmPriceChange: [
          "The price changed from Rs. 1,100.00 to Rs. 1,150.00. Tick the box to confirm the new price.",
        ],
      },
    });
    expect(await prisma.ingredientPurchase.count()).toBe(0);
    expect(await prisma.stockMovement.count()).toBe(0);
    expect(
      (
        await prisma.purchaseOption.findUniqueOrThrow({ where: { id: optionId } })
      ).latestPrice?.toFixed(2),
    ).toBe("1100.00");

    const confirmed = await recordPurchase(
      purchaseInput({
        ingredientId: butter,
        purchaseOptionId: optionId,
        pricePerPack: "1150",
        confirmPriceChange: true,
      }),
      admin.id,
    );
    expect(confirmed.ok).toBe(true);
    const option = await prisma.purchaseOption.findUniqueOrThrow({ where: { id: optionId } });
    expect(option.latestPrice?.toFixed(2)).toBe("1150.00");
    const [purchase] = await listPurchases(butter);
    expect(purchase).toMatchObject({ pricePerPack: "1150", priceChanged: true, packSize: "500" });
  });

  it("keeps each purchase's own price and pack size as the price history", async () => {
    const optionId = await makeOption(admin.id, butter, { packSize: "500", latestPrice: "1100" });
    await buy(admin.id, {
      ingredientId: butter,
      purchaseOptionId: optionId,
      pricePerPack: "1100",
      purchasedOn: "2026-09-01",
    });
    await buy(admin.id, {
      ingredientId: butter,
      purchaseOptionId: optionId,
      pricePerPack: "1200",
      confirmPriceChange: true,
      purchasedOn: "2026-09-15",
    });
    await buy(admin.id, {
      ingredientId: butter,
      newPackSize: "250",
      pricePerPack: "650",
      purchasedOn: "2026-10-01",
    });
    expect(
      (await listPurchases(butter)).map((p) => [
        p.purchasedOn,
        p.packSize,
        p.pricePerPack,
        p.priceChanged,
      ]),
    ).toEqual([
      ["2026-10-01", "250", "650", false],
      ["2026-09-15", "500", "1200", true],
      ["2026-09-01", "500", "1100", false],
    ]);
  });

  it("a first price on an option without one needs no confirmation and becomes its latest price", async () => {
    const optionId = await makeOption(admin.id, butter, { packSize: "500" });
    await buy(admin.id, { ingredientId: butter, purchaseOptionId: optionId, pricePerPack: "1000" });
    expect(
      (
        await prisma.purchaseOption.findUniqueOrThrow({ where: { id: optionId } })
      ).latestPrice?.toFixed(2),
    ).toBe("1000.00");
  });

  it("a new pack size can be saved as an option; a duplicate is refused", async () => {
    await buy(admin.id, {
      ingredientId: butter,
      newPackSize: "2",
      newPackUnit: "kg",
      pricePerPack: "4000",
      saveAsOption: true,
      newPackLabel: "Bulk",
    });
    const option = await prisma.purchaseOption.findFirstOrThrow({
      where: { ingredientId: butter },
    });
    expect([option.label, option.packSize.toFixed(4), option.latestPrice?.toFixed(4)]).toEqual([
      "Bulk",
      "2000.0000",
      "4000.0000",
    ]);
    const [purchase] = await listPurchases(butter);
    expect(purchase).toMatchObject({ optionLabel: "Bulk", baseQty: "2000" });

    const duplicate = await recordPurchase(
      purchaseInput({
        ingredientId: butter,
        newPackSize: "2000",
        pricePerPack: "4000",
        saveAsOption: true,
        newPackLabel: "Bulk",
      }),
      admin.id,
    );
    expect(duplicate).toMatchObject({
      ok: false,
      code: "DUPLICATE_OPTION",
      fieldErrors: { newPackSize: expect.any(Array) },
    });
    // Not saving it is fine: the purchase keeps its own size.
    await buy(admin.id, { ingredientId: butter, newPackSize: "2000", pricePerPack: "4000" });
    expect(await prisma.purchaseOption.count()).toBe(1);
  });

  it("refuses a wrong unit, an archived option, another ingredient's option, and archived ingredients", async () => {
    expect(
      await recordPurchase(
        purchaseInput({
          ingredientId: butter,
          newPackSize: "1",
          newPackUnit: "l",
          pricePerPack: "1",
        }),
        admin.id,
      ),
    ).toMatchObject({
      ok: false,
      code: "UNIT_MISMATCH",
    });
    const sugar = await makeIngredient(admin.id, { name: "Sugar" });
    const sugarOption = await makeOption(admin.id, sugar, { packSize: "1000" });
    expect(
      await recordPurchase(
        purchaseInput({ ingredientId: butter, purchaseOptionId: sugarOption, pricePerPack: "1" }),
        admin.id,
      ),
    ).toMatchObject({ ok: false, code: "UNKNOWN_OPTION" });
    await prisma.purchaseOption.update({
      where: { id: sugarOption },
      data: { archivedAt: new Date() },
    });
    expect(
      await recordPurchase(
        purchaseInput({ ingredientId: sugar, purchaseOptionId: sugarOption, pricePerPack: "1" }),
        admin.id,
      ),
    ).toMatchObject({ ok: false, code: "UNKNOWN_OPTION" });
    await prisma.ingredient.update({ where: { id: sugar }, data: { archivedAt: new Date() } });
    expect(
      await recordPurchase(
        purchaseInput({ ingredientId: sugar, newPackSize: "1", pricePerPack: "1" }),
        admin.id,
      ),
    ).toMatchObject({
      ok: false,
      code: "ARCHIVED",
    });
    expect(
      await recordPurchase(
        purchaseInput({ ingredientId: randomUUID(), newPackSize: "1", pricePerPack: "1" }),
        admin.id,
      ),
    ).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(await prisma.stockMovement.count()).toBe(0);
  });

  it("refuses a purchase too large for the columns", async () => {
    const result = await recordPurchase(
      purchaseInput({
        ingredientId: butter,
        newPackSize: "9999999999",
        packs: "10",
        pricePerPack: "1",
      }),
      admin.id,
    );
    expect(result).toMatchObject({ ok: false, code: "TOO_LARGE" });
  });
});

describe("duplicate submissions", () => {
  it("the same idempotency key twice records one purchase and returns it both times", async () => {
    const input = purchaseInput({ ingredientId: butter, newPackSize: "500", pricePerPack: "1000" });
    const first = await recordPurchase(input, admin.id);
    const second = await recordPurchase(input, admin.id);
    expect(second).toEqual(first);
    expect(await prisma.ingredientPurchase.count()).toBe(1);
    expect((await stockOf(prisma, butter)).stockQty).toBe("500.0000");
  });

  it("a double click (parallel submits with one key) records one purchase", async () => {
    useCookie(await signIn(admin.email));
    const form = {
      idempotencyKey: randomUUID(),
      ingredientId: butter,
      purchaseOptionId: "new",
      newPackSize: "500",
      newPackUnit: "g",
      packs: "1",
      pricePerPack: "1000",
      purchasedOn: "2026-10-01",
    };
    const results = await Promise.all(
      Array.from({ length: 5 }, () => actions.recordPurchase(form)),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    expect(new Set(results.map((r) => (r.ok ? r.data.purchaseId : null))).size).toBe(1);
    expect(await prisma.ingredientPurchase.count()).toBe(1);
    expect(await prisma.stockMovement.count()).toBe(1);
    expect((await stockOf(prisma, butter)).stockQty).toBe("500.0000");
  });

  it("the same key for another ingredient is refused, not silently accepted", async () => {
    const input = purchaseInput({ ingredientId: butter, newPackSize: "500", pricePerPack: "1000" });
    await recordPurchase(input, admin.id);
    const sugar = await makeIngredient(admin.id, { name: "Sugar" });
    expect(await recordPurchase({ ...input, ingredientId: sugar }, admin.id)).toMatchObject({
      ok: false,
      code: "IDEMPOTENCY_CONFLICT",
    });
  });

  it("stock changes are idempotent too", async () => {
    await changeStock(admin.id, {
      ingredientId: butter,
      kind: "OPENING",
      qty: "1000",
      unitCost: "2",
    });
    const waste = stockChangeInput({
      ingredientId: butter,
      kind: "WASTE",
      qty: "100",
      reason: "Dropped",
    });
    const results = await Promise.all([
      recordStockChange(waste, admin.id),
      recordStockChange(waste, admin.id),
      recordStockChange(waste, admin.id),
    ]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect((await stockOf(prisma, butter)).stockQty).toBe("900.0000");
    expect(await prisma.stockMovement.count({ where: { type: "WASTE" } })).toBe(1);
  });
});

describe("concurrency and atomicity", () => {
  it("10 concurrent purchases give the same stock and WAC as running them one by one", async () => {
    const sugar = await makeIngredient(admin.id, { name: "Sugar" });
    const prices = [
      "1000",
      "1100",
      "950",
      "1210.50",
      "999.99",
      "1005",
      "1300",
      "870.25",
      "1111.11",
      "1234.56",
    ];
    const packs = ["1", "2", "3", "1", "2", "3", "1", "2", "3", "4"];
    await changeStock(admin.id, {
      ingredientId: butter,
      kind: "OPENING",
      qty: "333",
      unitCost: "1.7",
    });
    await changeStock(admin.id, {
      ingredientId: sugar,
      kind: "OPENING",
      qty: "333",
      unitCost: "1.7",
    });

    await Promise.all(
      prices.map((price, i) =>
        buy(admin.id, {
          ingredientId: butter,
          newPackSize: "500",
          packs: packs[i],
          pricePerPack: price,
        }),
      ),
    );
    for (const [i, price] of prices.entries()) {
      await buy(admin.id, {
        ingredientId: sugar,
        newPackSize: "500",
        packs: packs[i],
        pricePerPack: price,
      });
    }
    const parallel = await stockOf(prisma, butter);
    const sequential = await stockOf(prisma, sugar);
    expect(parallel.stockQty).toBe(sequential.stockQty);
    expect(parallel.stockQty).toBe("11333.0000");
    // WAC is order-independent up to the 8 dp rounding applied after each step.
    expect(
      new Decimal(parallel.avgUnitCost ?? "NaN")
        .minus(sequential.avgUnitCost ?? "NaN")
        .abs()
        .lte("0.00000010"),
    ).toBe(true);
    expect(await prisma.stockMovement.count({ where: { ingredientId: butter } })).toBe(11);
    await expectLedgerReplays(prisma);
  });

  it("a failure after the movement insert rolls everything back", async () => {
    await changeStock(admin.id, {
      ingredientId: butter,
      kind: "OPENING",
      qty: "500",
      unitCost: "2",
    });
    // A test-only trigger makes the ingredients UPDATE (which runs after the movement insert) fail.
    await prisma.$executeRaw`CREATE FUNCTION test_fail_ingredient_update() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'forced failure'; END; $$`;
    await prisma.$executeRaw`CREATE TRIGGER test_fail_ingredient_update BEFORE UPDATE OF stock_qty ON ingredients
      FOR EACH ROW EXECUTE FUNCTION test_fail_ingredient_update()`;
    try {
      const optionId = await makeOption(admin.id, butter, { packSize: "500", latestPrice: "1000" });
      await expect(
        recordPurchase(
          purchaseInput({
            ingredientId: butter,
            purchaseOptionId: optionId,
            pricePerPack: "1100",
            confirmPriceChange: true,
          }),
          admin.id,
        ),
      ).rejects.toThrow(/forced failure/);
      expect(await prisma.ingredientPurchase.count()).toBe(0);
      expect(await prisma.stockMovement.count()).toBe(1);
      expect(
        (
          await prisma.purchaseOption.findUniqueOrThrow({ where: { id: optionId } })
        ).latestPrice?.toFixed(2),
      ).toBe("1000.00");
      expect(await stockOf(prisma, butter)).toEqual({
        stockQty: "500.0000",
        avgUnitCost: "2.00000000",
      });
    } finally {
      await prisma.$executeRaw`DROP TRIGGER test_fail_ingredient_update ON ingredients`;
      await prisma.$executeRaw`DROP FUNCTION test_fail_ingredient_update()`;
    }
  });
});

describe("reversing a purchase", () => {
  it("returns the stock at the price paid, once, with a linked REVERSAL movement", async () => {
    await changeStock(admin.id, {
      ingredientId: butter,
      kind: "OPENING",
      qty: "500",
      unitCost: "2",
    });
    const { purchaseId } = await buy(admin.id, {
      ingredientId: butter,
      newPackSize: "500",
      packs: "2",
      pricePerPack: "1100",
    });
    const result = await reversePurchase({ purchaseId, reason: "Wrong item" }, admin.id);
    if (!result.ok) throw new Error(result.code);
    expect(await stockOf(prisma, butter)).toEqual({
      stockQty: "500.0000",
      avgUnitCost: "1.99999999",
    });
    const reversal = await prisma.stockMovement.findUniqueOrThrow({
      where: { id: result.data.movementId },
    });
    const original = await prisma.stockMovement.findUniqueOrThrow({
      where: { idempotencyKey: `purchase:${purchaseId}` },
    });
    expect(reversal).toMatchObject({
      type: "REVERSAL",
      reversesMovementId: original.id,
      reason: "Wrong item",
      sourceId: purchaseId,
    });
    expect([
      reversal.qtyDelta.toFixed(4),
      reversal.unitCost.toFixed(8),
      reversal.valueDelta.toFixed(4),
    ]).toEqual(["-1000.0000", "2.20000000", "-2200.0000"]);
    expect((await listPurchases(butter))[0]?.reversed).toBe(true);

    expect(await reversePurchase({ purchaseId, reason: "Again" }, admin.id)).toMatchObject({
      ok: false,
      code: "ALREADY_REVERSED",
    });
    const parallel = await Promise.all(
      [1, 2].map(() => reversePurchase({ purchaseId, reason: "Race" }, admin.id)),
    );
    expect(parallel.every((r) => !r.ok)).toBe(true);
    expect(await prisma.stockMovement.count({ where: { type: "REVERSAL" } })).toBe(1);
  });

  it("parallel reversals of a fresh purchase let exactly one through", async () => {
    const { purchaseId } = await buy(admin.id, {
      ingredientId: butter,
      newPackSize: "500",
      pricePerPack: "1000",
    });
    const results = await Promise.all(
      [1, 2, 3].map(() => reversePurchase({ purchaseId, reason: "Race" }, admin.id)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.code === "ALREADY_REVERSED")).toHaveLength(2);
    expect((await stockOf(prisma, butter)).stockQty).toBe("0.0000");
  });

  it("is refused once the stock no longer holds the purchased quantity", async () => {
    const { purchaseId } = await buy(admin.id, {
      ingredientId: butter,
      newPackSize: "500",
      pricePerPack: "1000",
    });
    await changeStock(admin.id, { ingredientId: butter, kind: "WASTE", qty: "1", reason: "Spill" });
    const result = await reversePurchase({ purchaseId, reason: "Wrong" }, admin.id);
    expect(result).toMatchObject({ ok: false, code: "INSUFFICIENT_STOCK" });
    expect(await prisma.stockMovement.count({ where: { type: "REVERSAL" } })).toBe(0);
  });

  it("is refused when the remaining stock would be worth less than 0", async () => {
    const { purchaseId } = await buy(admin.id, {
      ingredientId: butter,
      newPackSize: "500",
      pricePerPack: "5000",
    });
    await buy(admin.id, { ingredientId: butter, newPackSize: "500", pricePerPack: "0.01" });
    await changeStock(admin.id, {
      ingredientId: butter,
      kind: "WASTE",
      qty: "400",
      reason: "Spoilt",
    });
    expect(await reversePurchase({ purchaseId, reason: "Wrong" }, admin.id)).toMatchObject({
      ok: false,
      code: "VALUE_BELOW_ZERO",
    });
  });

  it("returns NOT_FOUND for an unknown purchase", async () => {
    expect(
      await reversePurchase({ purchaseId: randomUUID(), reason: "x" }, admin.id),
    ).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });
});
