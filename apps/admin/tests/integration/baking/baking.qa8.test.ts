// QA M8 (independent): confirming and reversing baking sessions, checked against plan §7 and
// ARCH §4.4, §4.5, §4.8, §4.9, §6.2, §6.3, §8.2 (G-03, G-06, G-11) and D-01, D-09, D-44, D-46.
// Expected numbers are hand-computed (and re-checked with a separate decimal.js script), never
// copied from the implementation. Only gaps left by confirm.test.ts and schema.test.ts are here.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDraftSchema,
  updateDraftSchema,
  type CreateDraftFormInput,
} from "@/features/baking/schemas";
import {
  cancelDraft,
  confirmSession,
  createDraft,
  reverseSession,
  updateDraft,
} from "@/features/baking/service";
import { getConfirmPreview, getSession } from "@/features/baking/queries";
import { recordPurchase, recordStockChange } from "@/features/inventory/service";
import { createCookieType } from "@/features/recipes/service";
import { Decimal } from "@haru/domain/decimal";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin } from "../../helpers/auth";
import {
  buy,
  expectLedgerReplays,
  makeIngredient,
  purchaseInput,
  stockChangeInput,
  stockOf,
} from "../../helpers/inventory";
import { cookieTypeInput } from "../../helpers/recipes";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prisma = createTestPrisma();
let admin: { id: string };
let flour: string;
let eggs: string;
/** 550 g flour + 1 egg = 600 g base (the plan example). */
let plan: string;
/** 450 g flour + 3 eggs = 600 g base. */
let eggy: string;
/** 12 eggs = 600 g base. */
let omelette: string;

beforeAll(async () => {
  admin = await newAdmin({ name: "QA8 Baker" });
});
beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, cost_snapshots, baking_sessions, baking_session_items, baking_consumption, ingredients, purchase_options, ingredient_purchases, stock_movements, settings CASCADE`;
  flour = await makeIngredient(admin.id, { name: "QA8 Flour", category: "FLOUR_GRAIN" });
  eggs = await makeIngredient(admin.id, {
    name: "QA8 Eggs",
    category: "EGG",
    baseUnit: "PIECE",
    gramsPerUnit: "50",
  });
  // 5,000 g flour at Rs. 0.80/g and 30 eggs at Rs. 60.00.
  await buy(admin.id, { ingredientId: flour, newPackSize: "5000", pricePerPack: "4000" });
  await buy(admin.id, {
    ingredientId: eggs,
    newPackSize: "30",
    newPackUnit: "piece",
    pricePerPack: "1800",
  });
  plan = await cookieType("QA8 Plan", [
    { ingredientId: flour, qty: "550", unit: "g" },
    { ingredientId: eggs, qty: "1", unit: "piece" },
  ]);
  eggy = await cookieType("QA8 Eggy", [
    { ingredientId: flour, qty: "450", unit: "g" },
    { ingredientId: eggs, qty: "3", unit: "piece" },
  ]);
  omelette = await cookieType("QA8 Omelette", [{ ingredientId: eggs, qty: "12", unit: "piece" }]);
});
afterAll(async () => {
  await prisma.$disconnect();
});

async function cookieType(name: string, lines: Parameters<typeof cookieTypeInput>[0]) {
  return unwrap(await createCookieType(cookieTypeInput(lines, { name }), admin.id)).versionId;
}

function unwrap<T>(result: { ok: true; data: T } | { ok: false; code: string; message: string }) {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.data;
}

type Item = CreateDraftFormInput["items"][number];
const item = (recipeVersionId: string, overrides: Partial<Item> = {}): Item => ({
  recipeVersionId,
  cookieWeightG: "50",
  cookiesProduced: "12",
  wasteCount: "0",
  ...overrides,
});

function form(overrides: Partial<CreateDraftFormInput> = {}): CreateDraftFormInput {
  return {
    idempotencyKey: randomUUID(),
    bakedOn: "2026-10-19",
    ovenHours: "1",
    ovenMinutes: "0",
    items: [item(plan)],
    ...overrides,
  };
}

async function draft(overrides: Partial<CreateDraftFormInput> = {}) {
  return unwrap(await createDraft(createDraftSchema.parse(form(overrides)), admin.id)).sessionId;
}

const confirm = (sessionId: string, lockVersion = 0) =>
  confirmSession({ sessionId, lockVersion }, admin.id);

const str = (v: { toString(): string } | null | undefined) => (v == null ? null : v.toString());

async function bakingMovements(sessionId: string) {
  return prisma.stockMovement.count({
    where: { type: "BAKING_CONSUMPTION", sourceId: sessionId },
  });
}

describe("QA8 deduction quantities (D-01, G-03)", () => {
  it("rounds eggs up per item, not over the shared total, and costs the whole session from it", async () => {
    // Plan 12 × 70 g = 840 g: factor 1.4 → 1.4 eggs → 2, flour 770 g.
    // Eggy 10 × 50 g = 500 g: factor 5/6 → 2.5 eggs → 3, flour 375 g.
    // Eggs taken = 2 + 3 = 5 (rounding the shared 3.9 would wrongly give 4). Flour 1,145 g.
    const id = await draft({
      items: [
        item(plan, { cookieWeightG: "70" }),
        item(eggy, { cookiesProduced: "10", wasteCount: "1" }),
      ],
    });
    const view = await getSession(id);
    if (!view) throw new Error("no session");
    const preview = await getConfirmPreview(view);
    expect(preview.deductions.map((d) => [d.ingredientId, d.qty])).toEqual(
      expect.arrayContaining([
        [eggs, "5"],
        [flour, "1145"],
      ]),
    );

    unwrap(await confirm(id));
    expect(await stockOf(prisma, eggs)).toEqual({
      stockQty: "25.0000",
      avgUnitCost: "60.00000000",
    });
    expect(await stockOf(prisma, flour)).toEqual({
      stockQty: "3855.0000",
      avgUnitCost: "0.80000000",
    });

    const session = await prisma.bakingSession.findUniqueOrThrow({
      where: { id },
      include: {
        items: {
          orderBy: { sortOrder: "asc" },
          include: { consumption: { where: { ingredientId: eggs } } },
        },
      },
    });
    expect(
      session.items.map((i) =>
        i.consumption.map((c) => [str(c.scaledQty), str(c.deductedQty), str(c.cost)]),
      ),
    ).toEqual([[["1.4", "2", "120"]], [["2.5", "3", "180"]]]);
    // Oven 60 min × Rs. 150 = Rs. 150 split 840 : 500 → 94.02985… / 55.97014… →
    // floor 94.0298 + 55.9701 = 149.9999, the extra 0.0001 to the larger remainder (first item).
    // Plan: 770 × 0.8 + 2 × 60 = 736; + 94.0299 = 830.0299; / 12 = 69.16915… → 69.1692.
    // Eggy: 375 × 0.8 + 3 × 60 = 480; + 55.9701 = 535.9701; / 10 = 53.5970; / 9 saleable = 59.5522…
    expect(
      session.items.map((i) =>
        [i.ingredientCost, i.ovenCost, i.totalCost, i.costPerCookie, i.costPerSaleable].map(str),
      ),
    ).toEqual([
      ["736", "94.0299", "830.0299", "69.1692", "69.1692"],
      ["480", "55.9701", "535.9701", "53.597", "59.5522"],
    ]);
    // Session: 1,216 + 150 = 1,366 over 22 produced = 62.0909…
    expect(
      [session.ingredientCost, session.ovenCost, session.totalCost, session.costPerCookie].map(str),
    ).toEqual(["1216", "150", "1366", "62.0909"]);
    expect(session.totalCookies).toBe(22);
    await expectLedgerReplays(prisma);
  });

  it("G-11 through confirmation: Rs. 1,000 + Rs. 225 over 24 produced, 2 wasted", async () => {
    // 1,000 g flour (Rs. 0.80) + 200 g sugar (Rs. 1.00) = 1,200 g base, baked 24 × 50 g (factor 1).
    const sugar = await makeIngredient(admin.id, { name: "QA8 Sugar" });
    await buy(admin.id, { ingredientId: sugar, newPackSize: "1000", pricePerPack: "1000" });
    const g11 = await cookieType("QA8 G11", [
      { ingredientId: flour, qty: "1000", unit: "g" },
      { ingredientId: sugar, qty: "200", unit: "g" },
    ]);
    const id = await draft({
      ovenHours: "1",
      ovenMinutes: "30",
      items: [item(g11, { cookiesProduced: "24", wasteCount: "2" })],
    });
    unwrap(await confirm(id));
    const session = await prisma.bakingSession.findUniqueOrThrow({
      where: { id },
      include: { items: true },
    });
    expect(
      [session.ingredientCost, session.ovenCost, session.totalCost, session.costPerCookie].map(str),
    ).toEqual(["1000", "225", "1225", "51.0417"]);
    expect(str(session.items[0]?.costPerSaleable)).toBe("55.6818");
    expect((await getSession(id))?.actual?.costPerSaleable).toMatch(/^55\.6818/);
    expect((await stockOf(prisma, sugar)).stockQty).toBe("800.0000");
  });

  it("all wasted and no oven time: cost per saleable is empty and the oven share is 0", async () => {
    // 12 × 50 g of the plan recipe: 550 g × 0.8 + 1 egg × 60 = Rs. 500, oven 0 → Rs. 41.6667 each.
    const id = await draft({
      ovenHours: "0",
      ovenMinutes: "0",
      items: [item(plan, { wasteCount: "12" })],
    });
    unwrap(await confirm(id));
    const session = await prisma.bakingSession.findUniqueOrThrow({
      where: { id },
      include: { items: true, costSnapshots: { where: { kind: "ACTUAL" } } },
    });
    expect([session.ovenCost, session.totalCost, session.costPerCookie].map(str)).toEqual([
      "0",
      "500",
      "41.6667",
    ]);
    expect(
      [session.items[0]?.ovenCost, session.items[0]?.costPerSaleable].map((v) => str(v)),
    ).toEqual(["0", null]);
    expect(session.costSnapshots.find((s) => s.component === "OVEN")?.amount.toString()).toBe("0");
  });

  it("takes stock down to exactly 0 (WAC kept), then the next confirm is short", async () => {
    // Omelette 30 × 50 g = 1,500 g: factor 2.5 → 30 eggs, all that is in stock.
    const all = await draft({ items: [item(omelette, { cookiesProduced: "30" })] });
    unwrap(await confirm(all));
    expect(await stockOf(prisma, eggs)).toEqual({ stockQty: "0.0000", avgUnitCost: "60.00000000" });
    const next = await draft();
    expect(await confirm(next)).toMatchObject({
      ok: false,
      code: "INSUFFICIENT_STOCK",
      fieldErrors: { shortages: ["QA8 Eggs: needs 1 pc, 0 pcs in stock (short by 1 pc)"] },
    });
    expect(await bakingMovements(next)).toBe(0);
    await expectLedgerReplays(prisma);
  });
});

describe("QA8 persisted costs equal the calc (M8 acceptance 1)", () => {
  it("QA8-1 (owner decision 2026-10-19, D-46): an item's ingredient cost is the sum of its ledger values", async () => {
    // Plan 7 × 50 g = 350 g: flour 550 × 350 / 600 = 320.8333… g, 7/12 egg → 1 egg.
    // 320.8333 g is deducted (4 dp) at 0.8 = ledger value 256.6666; + 60 for the egg = 316.6666,
    // so the session reconciles with the stock ledger exactly (not 316.6667 from the exact qty).
    const id = await draft({ ovenHours: "0", items: [item(plan, { cookiesProduced: "7" })] });
    unwrap(await confirm(id));
    const [only] = await prisma.bakingSessionItem.findMany({ where: { bakingSessionId: id } });
    expect(str(only?.ingredientCost)).toBe("316.6666");
    const ledger = await prisma.stockMovement.findMany({
      where: { type: "BAKING_CONSUMPTION", sourceId: id },
    });
    expect(
      ledger.reduce((sum, m) => sum.minus(m.valueDelta.toString()), new Decimal(0)).toFixed(),
    ).toBe("316.6666");
  });
});

describe("QA8 concurrency (§6.2, D-08)", () => {
  it("a confirm racing a waste of the same eggs: exactly one gets the stock, never below 0", async () => {
    // Omelette 12 × 50 g needs 12 of the 30 eggs; the waste takes 20. Both together need 32.
    const id = await draft({ items: [item(omelette)] });
    const [confirmed, wasted] = await Promise.all([
      confirm(id),
      recordStockChange(
        stockChangeInput({
          ingredientId: eggs,
          kind: "WASTE",
          qty: "20",
          unit: "piece",
          reason: "Dropped tray",
        }),
        admin.id,
      ),
    ]);
    expect([confirmed.ok, wasted.ok].filter(Boolean)).toHaveLength(1);
    const session = await prisma.bakingSession.findUniqueOrThrow({ where: { id } });
    if (confirmed.ok) {
      expect(session.status).toBe("CONFIRMED");
      expect((await stockOf(prisma, eggs)).stockQty).toBe("18.0000");
      expect(await bakingMovements(id)).toBe(1);
    } else {
      expect(confirmed).toMatchObject({ code: "INSUFFICIENT_STOCK" });
      expect(session.status).toBe("DRAFT");
      expect((await stockOf(prisma, eggs)).stockQty).toBe("10.0000");
      expect(await bakingMovements(id)).toBe(0);
      expect(await prisma.bakingConsumption.count()).toBe(0);
    }
    await expectLedgerReplays(prisma);
  });

  it("a confirm racing a purchase deducts at the WAC the ledger had just before it", async () => {
    const id = await draft();
    const [confirmed] = await Promise.all([
      confirm(id),
      recordPurchase(
        purchaseInput({ ingredientId: flour, newPackSize: "5000", pricePerPack: "10000" }),
        admin.id,
      ),
    ]);
    unwrap(confirmed);
    const consumed = await prisma.bakingConsumption.findFirstOrThrow({
      where: { ingredientId: flour },
      include: { stockMovement: true },
    });
    const before = await prisma.stockMovement.findFirstOrThrow({
      where: { ingredientId: flour, occurredAt: { lte: consumed.stockMovement.occurredAt } },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      skip: 1,
    });
    // Either Rs. 0.80 (before the purchase) or the blended WAC (after it), never a mix.
    expect(consumed.unitCost.toString()).toBe(before.avgUnitCostAfter.toString());
    expect(consumed.cost.toString()).toBe(
      consumed.deductedQty.times(consumed.unitCost).toDecimalPlaces(4).toString(),
    );
    await expectLedgerReplays(prisma);
  });

  it("confirm, save and cancel on the same lock version together: exactly one wins, five times", async () => {
    for (let round = 0; round < 5; round += 1) {
      const id = await draft();
      const results = await Promise.all([
        confirm(id, 0),
        updateDraft(
          updateDraftSchema.parse({
            ...form({ items: [item(plan, { cookiesProduced: "6" })] }),
            sessionId: id,
            lockVersion: 0,
          }),
        ),
        cancelDraft({ sessionId: id, lockVersion: 0 }, admin.id),
      ]);
      const winners = results.map((r) => r.ok);
      expect(winners.filter(Boolean)).toHaveLength(1);
      const session = await prisma.bakingSession.findUniqueOrThrow({
        where: { id },
        include: { items: true },
      });
      const movements = await bakingMovements(id);
      if (winners[0]) {
        expect(session.status).toBe("CONFIRMED");
        expect(session.items.map((i) => i.cookiesProduced)).toEqual([12]);
        expect(movements).toBe(2);
      } else {
        expect(session.status).toBe(winners[1] ? "DRAFT" : "CANCELLED");
        expect(movements).toBe(0);
        expect(session.items.every((i) => i.totalCost === null)).toBe(true);
      }
    }
    await expectLedgerReplays(prisma);
  });
});

describe("QA8 reversal (§4.5, §6.3, D-09)", () => {
  it("returns stock at the original unit cost after a later purchase moved the WAC", async () => {
    // Confirm: plan 12 × 50 g takes 550 g flour at Rs. 0.80 and 1 egg at Rs. 60.
    const id = await draft();
    unwrap(await confirm(id));
    // Then 5,000 g at Rs. 2.00/g: (4,450 × 0.8 + 10,000) / 9,450 = 1.43492063…
    await buy(admin.id, { ingredientId: flour, newPackSize: "5000", pricePerPack: "10000" });
    expect(await stockOf(prisma, flour)).toEqual({
      stockQty: "9450.0000",
      avgUnitCost: "1.43492063",
    });
    unwrap(await reverseSession({ sessionId: id, reason: "Wrong tray" }, admin.id));
    // 550 g back at Rs. 0.80: (9,450 × 1.43492063 + 440) / 10,000 = 1.3999999953… → 1.40000000, stock 10,000 g.
    expect(await stockOf(prisma, flour)).toEqual({
      stockQty: "10000.0000",
      avgUnitCost: "1.40000000",
    });
    const reversal = await prisma.stockMovement.findFirstOrThrow({
      where: { type: "REVERSAL", ingredientId: flour },
    });
    expect([reversal.qtyDelta, reversal.unitCost, reversal.valueDelta].map(str)).toEqual([
      "550",
      "0.8",
      "440",
    ]);
    expect(await stockOf(prisma, eggs)).toEqual({
      stockQty: "30.0000",
      avgUnitCost: "60.00000000",
    });
    // The confirmed costs are kept for the record.
    expect(str((await prisma.bakingSession.findUniqueOrThrow({ where: { id } })).totalCost)).toBe(
      "650",
    );
    await expectLedgerReplays(prisma);
  });
});

describe("QA8 database guards against a later transaction (D-44, D-46)", () => {
  it("a later transaction can't claim to be the confirming one, nor change or remove ACTUAL costs", async () => {
    const id = await draft();
    unwrap(await confirm(id));
    const [first] = await prisma.bakingSessionItem.findMany({ where: { bakingSessionId: id } });
    const movement = await prisma.stockMovement.findFirstOrThrow({ where: { type: "PURCHASE" } });
    // Re-stamping confirmed_xact to the current transaction would open the ACTUAL/consumption guards.
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`UPDATE baking_sessions SET confirmed_xact = pg_current_xact_id() WHERE id = ${id}`;
        await tx.$executeRaw`INSERT INTO baking_consumption (id, baking_session_item_id, ingredient_id,
          scaled_qty, deducted_qty, unit_cost, cost, stock_movement_id)
          VALUES (${randomUUID()}, ${first?.id}, ${flour}, 1, 1, 1, 1, ${movement.id})`;
      }),
    ).rejects.toThrow(/confirmed_xact is set only by the confirming transaction/);
    await expect(
      prisma.$executeRaw`UPDATE cost_snapshots SET amount = 0 WHERE kind = 'ACTUAL'`,
    ).rejects.toThrow(/append-only/);
    await expect(
      prisma.$executeRaw`DELETE FROM cost_snapshots WHERE kind = 'ACTUAL'`,
    ).rejects.toThrow(/append-only/);
    await expect(
      prisma.$executeRaw`UPDATE stock_movements SET qty_delta = 0 WHERE source_id = ${id}`,
    ).rejects.toThrow();
    // A draft can't be flipped with someone else's transaction id either.
    const other = await draft();
    await expect(
      prisma.$executeRaw`UPDATE baking_sessions SET status = 'CONFIRMED', confirmed_at = now(),
        confirmed_by_id = ${admin.id}, confirmed_xact = '1'::xid8, oven_cost = 0,
        ingredient_cost = 0, total_cost = 0, total_cookies = 12, cost_per_cookie = 0
        WHERE id = ${other}`,
    ).rejects.toThrow(/confirmed_xact is set only by the confirming transaction/);
    expect(await prisma.bakingConsumption.count()).toBe(2);
    expect(await prisma.costSnapshot.count({ where: { kind: "ACTUAL" } })).toBe(4);
  });
});
