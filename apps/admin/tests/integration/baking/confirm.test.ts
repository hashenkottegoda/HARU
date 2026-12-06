// M8: confirming a draft exactly once, reversing it and re-recording it (ARCH §4.9, §6.2, §6.3,
// §8.3). Deductions, persisted costs, ACTUAL snapshots, parallel confirms, shortages, the ledger
// replay invariant and the database guards.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/features/baking/actions";
import {
  createDraftSchema,
  updateDraftSchema,
  type CreateDraftFormInput,
} from "@/features/baking/schemas";
import {
  cancelDraft,
  confirmSession,
  createDraft,
  duplicateSession,
  reverseSession,
  updateDraft,
} from "@/features/baking/service";
import { getConfirmPreview, getSession } from "@/features/baking/queries";
import { estimateSession } from "@/features/baking/session.calc";
import { createCookieType } from "@/features/recipes/service";
import { Decimal } from "@haru/domain/decimal";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin, redirectTarget, signIn, useCookie } from "../../helpers/auth";
import { buy, expectLedgerReplays, makeIngredient, stockOf } from "../../helpers/inventory";
import { cookieTypeInput } from "../../helpers/recipes";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prisma = createTestPrisma();
let admin: { id: string; email: string };
let flour: string;
let eggs: string;
/** 550 g flour + 1 egg = 600 g, 12 × 50 g. */
let plan: string;
/** 900 g flour, 12 × 75 g. */
let large: string;

beforeAll(async () => {
  admin = await newAdmin({ name: "Confirmer" });
});
beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, cost_snapshots, baking_sessions, baking_session_items, baking_consumption, ingredients, purchase_options, ingredient_purchases, stock_movements, settings CASCADE`;
  flour = await makeIngredient(admin.id, { name: "Flour", category: "FLOUR_GRAIN" });
  eggs = await makeIngredient(admin.id, {
    name: "Eggs",
    category: "EGG",
    baseUnit: "PIECE",
    gramsPerUnit: "50",
  });
  // In stock: 5,000 g flour at Rs. 0.80/g and 30 eggs at Rs. 60.
  await buy(admin.id, { ingredientId: flour, newPackSize: "5000", pricePerPack: "4000" });
  await buy(admin.id, {
    ingredientId: eggs,
    newPackSize: "30",
    newPackUnit: "piece",
    pricePerPack: "1800",
  });
  plan = await cookieType("Plan Example", [
    { ingredientId: flour, qty: "550", unit: "g" },
    { ingredientId: eggs, qty: "1", unit: "piece" },
  ]);
  large = await cookieType("Large", [{ ingredientId: flour, qty: "900", unit: "g" }], "75");
});
afterAll(async () => {
  await prisma.$disconnect();
});

async function cookieType(
  name: string,
  lines: Parameters<typeof cookieTypeInput>[0],
  standardCookieWeightG = "50",
) {
  return unwrap(
    await createCookieType(cookieTypeInput(lines, { name, standardCookieWeightG }), admin.id),
  ).versionId;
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

/** G-07's session: plan 12 × 50 g + large 12 × 75 g (2 wasted), 90 min at Rs. 150. */
function form(overrides: Partial<CreateDraftFormInput> = {}): CreateDraftFormInput {
  return {
    idempotencyKey: randomUUID(),
    bakedOn: "2026-10-18",
    ovenHours: "1",
    ovenMinutes: "30",
    items: [item(plan), item(large, { cookieWeightG: "75", wasteCount: "2" })],
    ...overrides,
  };
}

async function draft(overrides: Partial<CreateDraftFormInput> = {}) {
  return unwrap(await createDraft(createDraftSchema.parse(form(overrides)), admin.id)).sessionId;
}

const confirm = (sessionId: string, lockVersion = 0) =>
  confirmSession({ sessionId, lockVersion }, admin.id);

async function counts() {
  return {
    movements: await prisma.stockMovement.count(),
    consumption: await prisma.bakingConsumption.count(),
    actual: await prisma.costSnapshot.count({ where: { kind: "ACTUAL" } }),
  };
}

describe("confirmSession", () => {
  it("deducts what each item used and stores actual costs equal to the calc (G-07)", async () => {
    const id = await draft();
    const before = await counts();
    expect(await confirm(id)).toEqual({ ok: true, data: { sessionId: id } });

    // 550 + 900 = 1,450 g flour and 1 egg.
    expect(await stockOf(prisma, flour)).toEqual({
      stockQty: "3550.0000",
      avgUnitCost: "0.80000000",
    });
    expect(await stockOf(prisma, eggs)).toEqual({
      stockQty: "29.0000",
      avgUnitCost: "60.00000000",
    });
    const movements = await prisma.stockMovement.findMany({
      where: { type: "BAKING_CONSUMPTION" },
      orderBy: { idempotencyKey: "asc" },
    });
    expect(movements).toHaveLength(3);
    expect(movements.every((m) => m.sourceType === "BAKING_SESSION" && m.sourceId === id)).toBe(
      true,
    );
    expect(movements.every((m) => m.idempotencyKey.startsWith(`bake:${id}:`))).toBe(true);

    const session = await prisma.bakingSession.findUniqueOrThrow({
      where: { id },
      include: {
        items: { orderBy: { sortOrder: "asc" }, include: { consumption: true } },
        costSnapshots: { where: { kind: "ACTUAL" }, orderBy: { component: "asc" } },
      },
    });
    expect(session).toMatchObject({
      status: "CONFIRMED",
      confirmedById: admin.id,
      totalCookies: 24,
    });
    expect(
      [session.ovenCost, session.ingredientCost, session.totalCost, session.costPerCookie].map(
        (v) => v?.toString(),
      ),
    ).toEqual(["225", "1220", "1445", "60.2083"]);
    expect(
      session.items.map((i) =>
        [i.ingredientCost, i.ovenCost, i.totalCost, i.costPerCookie, i.costPerSaleable].map((v) =>
          v?.toString(),
        ),
      ),
    ).toEqual([
      ["500", "90", "590", "49.1667", "49.1667"],
      ["720", "135", "855", "71.25", "85.5"],
    ]);
    expect(
      session.items[0]?.consumption.map((c) => [c.deductedQty.toString(), c.cost.toString()]),
    ).toEqual(
      expect.arrayContaining([
        ["550", "440"],
        ["1", "60"],
      ]),
    );
    expect(session.costSnapshots.map((s) => [s.component, s.amount.toString()])).toEqual([
      ["INGREDIENT", "1220"],
      ["OVEN", "225"],
    ]);

    // The same numbers as the calc, at the WAC the deduction used.
    const calc = estimateSession({
      items: [
        {
          lines: [
            { ingredientId: flour, unit: "G", qty: new Decimal(550), unitCost: new Decimal("0.8") },
            { ingredientId: eggs, unit: "PIECE", qty: new Decimal(1), unitCost: new Decimal(60) },
          ],
          baseDoughG: new Decimal(600),
          cookieWeightG: new Decimal(50),
          cookiesProduced: 12,
          wasteCount: 0,
        },
        {
          lines: [
            { ingredientId: flour, unit: "G", qty: new Decimal(900), unitCost: new Decimal("0.8") },
          ],
          baseDoughG: new Decimal(900),
          cookieWeightG: new Decimal(75),
          cookiesProduced: 12,
          wasteCount: 2,
        },
      ],
      ovenMinutes: 90,
      ovenRate: new Decimal(150),
    });
    expect(session.totalCost?.toString()).toBe(calc.totalCost.toFixed());
    expect(session.costPerCookie?.toString()).toBe(calc.costPerCookie.toDecimalPlaces(4).toFixed());

    expect(await counts()).toEqual({
      movements: before.movements + 3,
      consumption: 3,
      actual: before.actual + 6,
    });
    await expectLedgerReplays(prisma);
  });

  it("deducts pieces whole, rounded up per item (G-03, D-01)", async () => {
    // 24 × 70 g: factor 2.8, so 2.8 eggs are shown and 3 are taken; 1,540 g flour.
    const id = await draft({ items: [item(plan, { cookiesProduced: "24", cookieWeightG: "70" })] });
    unwrap(await confirm(id));
    const consumption = await prisma.bakingConsumption.findMany({ where: { ingredientId: eggs } });
    expect(consumption.map((c) => [c.scaledQty.toString(), c.deductedQty.toString()])).toEqual([
      ["2.8", "3"],
    ]);
    expect((await stockOf(prisma, eggs)).stockQty).toBe("27.0000");
    expect((await stockOf(prisma, flour)).stockQty).toBe("3460.0000");
  });

  it("confirms once: two parallel confirms give one session and one set of movements", async () => {
    const id = await draft();
    const before = await counts();
    const results = await Promise.all([confirm(id), confirm(id)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ ok: false, code: "ALREADY_CONFIRMED" });
    expect(await counts()).toEqual({
      movements: before.movements + 3,
      consumption: 3,
      actual: before.actual + 6,
    });
    expect(await confirm(id)).toMatchObject({ ok: false, code: "ALREADY_CONFIRMED" });
  });

  it("reports every shortage at once, writes nothing and keeps the draft", async () => {
    // 24 × 500 g needs 11,000 g flour and 20 eggs; 30 × 75 g of large needs 2,250 g more.
    const id = await draft({
      items: [
        item(plan, { cookiesProduced: "24", cookieWeightG: "500" }),
        item(large, { cookiesProduced: "30", cookieWeightG: "75" }),
      ],
    });
    unwrap(await changeEggs("-15"));
    const before = await counts();
    const result = await confirm(id);
    expect(result).toMatchObject({
      ok: false,
      code: "INSUFFICIENT_STOCK",
      message: "2 ingredients are short in stock. Record the stock, then confirm again.",
      fieldErrors: {
        shortages: [
          "Flour: needs 13,250.0 g, 5,000.0 g in stock (short by 8,250.0 g)",
          "Eggs: needs 20 pcs, 15 pcs in stock (short by 5 pcs)",
        ],
      },
    });
    expect(await counts()).toEqual(before);
    expect(await stockOf(prisma, flour)).toEqual({
      stockQty: "5000.0000",
      avgUnitCost: "0.80000000",
    });
    const session = await prisma.bakingSession.findUniqueOrThrow({
      where: { id },
      include: { items: true },
    });
    expect(session.status).toBe("DRAFT");
    expect(session.items.every((i) => i.totalCost === null)).toBe(true);
  });

  it("refuses a stale page, a cancelled or unknown session, and nothing is written", async () => {
    const id = await draft();
    unwrap(
      await updateDraft(updateDraftSchema.parse({ ...form(), sessionId: id, lockVersion: 0 })),
    );
    const before = await counts();
    expect(await confirm(id, 0)).toMatchObject({
      ok: false,
      code: "STALE",
      message: expect.stringMatching(/Reload/),
    });
    const cancelled = await draft();
    unwrap(await cancelDraft({ sessionId: cancelled, lockVersion: 0 }, admin.id));
    expect(await confirm(cancelled, 1)).toMatchObject({ ok: false, code: "NOT_DRAFT" });
    expect(await confirm(randomUUID())).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await counts()).toEqual(before);
  });

  it("keeps a confirmed session's costs when prices change, and refuses edits and cancels", async () => {
    const id = await draft();
    unwrap(await confirm(id));
    await buy(admin.id, { ingredientId: flour, newPackSize: "5000", pricePerPack: "10000" });
    const session = await prisma.bakingSession.findUniqueOrThrow({ where: { id } });
    expect(session.totalCost?.toString()).toBe("1445");
    expect(
      await updateDraft(updateDraftSchema.parse({ ...form(), sessionId: id, lockVersion: 0 })),
    ).toMatchObject({
      ok: false,
      code: "NOT_DRAFT",
    });
    expect(await cancelDraft({ sessionId: id, lockVersion: 0 }, admin.id)).toMatchObject({
      ok: false,
      code: "NOT_DRAFT",
    });
  });

  it("only the confirming transaction can add consumption or actual costs", async () => {
    const id = await draft();
    unwrap(await confirm(id));
    const [first] = await prisma.bakingSessionItem.findMany({ where: { bakingSessionId: id } });
    const movement = await prisma.stockMovement.findFirstOrThrow({ where: { type: "PURCHASE" } });
    await expect(
      prisma.$executeRaw`INSERT INTO cost_snapshots (id, kind, component, amount, baking_session_id)
        VALUES (${randomUUID()}, 'ACTUAL', 'PACKAGING', 1, ${id})`,
    ).rejects.toThrow(/only by the transaction that confirms the session/);
    await expect(
      prisma.$executeRaw`INSERT INTO baking_consumption (id, baking_session_item_id, ingredient_id,
        scaled_qty, deducted_qty, unit_cost, cost, stock_movement_id)
        VALUES (${randomUUID()}, ${first?.id}, ${flour}, 1, 1, 1, 1, ${movement.id})`,
    ).rejects.toThrow(/only by the transaction that confirms the session/);
    await expect(
      prisma.$executeRaw`UPDATE baking_session_items SET total_cost = 1 WHERE baking_session_id = ${id}`,
    ).rejects.toThrow(/Only a draft session's items can change/);
  });
});

describe("reverseSession", () => {
  it("returns the stock through linked REVERSAL movements, once, and the ledger replays", async () => {
    const id = await draft();
    unwrap(await confirm(id));
    expect(await reverseSession({ sessionId: id, reason: "Wrong weights" }, admin.id)).toEqual({
      ok: true,
      data: { sessionId: id },
    });
    expect(await stockOf(prisma, flour)).toEqual({
      stockQty: "5000.0000",
      avgUnitCost: "0.80000000",
    });
    expect(await stockOf(prisma, eggs)).toEqual({
      stockQty: "30.0000",
      avgUnitCost: "60.00000000",
    });
    const reversals = await prisma.stockMovement.findMany({ where: { type: "REVERSAL" } });
    const consumed = await prisma.bakingConsumption.findMany();
    expect(reversals.map((r) => r.reversesMovementId).sort()).toEqual(
      consumed.map((c) => c.stockMovementId).sort(),
    );
    expect(reversals.every((r) => r.reason === "Wrong weights" && r.sourceId === id)).toBe(true);
    const session = await prisma.bakingSession.findUniqueOrThrow({ where: { id } });
    expect(session).toMatchObject({
      status: "REVERSED",
      reversedById: admin.id,
      reversalReason: "Wrong weights",
    });
    // Costs and snapshots stay for the record.
    expect(session.totalCost?.toString()).toBe("1445");
    expect(await prisma.costSnapshot.count({ where: { kind: "ACTUAL" } })).toBe(6);

    const movements = await prisma.stockMovement.count();
    expect(await reverseSession({ sessionId: id, reason: "Again" }, admin.id)).toMatchObject({
      ok: false,
      code: "ALREADY_REVERSED",
    });
    expect(await prisma.stockMovement.count()).toBe(movements);
    await expectLedgerReplays(prisma);
  });

  it("reverses once when two arrive together, and only confirmed sessions", async () => {
    const id = await draft();
    unwrap(await confirm(id));
    const results = await Promise.all([
      reverseSession({ sessionId: id, reason: "A" }, admin.id),
      reverseSession({ sessionId: id, reason: "B" }, admin.id),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.stockMovement.count({ where: { type: "REVERSAL" } })).toBe(3);
    const other = await draft();
    expect(await reverseSession({ sessionId: other, reason: "No" }, admin.id)).toMatchObject({
      ok: false,
      code: "NOT_CONFIRMED",
    });
  });
});

describe("duplicateSession", () => {
  it("re-records a reversed session as a linked draft at today's rate, once", async () => {
    const id = await draft({ notes: "First try" });
    unwrap(await confirm(id));
    expect(await duplicateSession({ sessionId: id }, admin.id)).toMatchObject({
      ok: false,
      code: "NOT_REVERSED",
    });
    unwrap(await reverseSession({ sessionId: id, reason: "Wrong weights" }, admin.id));
    await prisma.setting.upsert({
      where: { key: "oven_rate_lkr_per_hour" },
      create: { key: "oven_rate_lkr_per_hour", value: "200.0000", updatedById: admin.id },
      update: { value: "200.0000" },
    });
    const [a, b] = await Promise.all([
      duplicateSession({ sessionId: id }, admin.id),
      duplicateSession({ sessionId: id }, admin.id),
    ]);
    const copyId = unwrap(a).sessionId;
    expect(unwrap(b).sessionId).toBe(copyId);
    const copy = await prisma.bakingSession.findUniqueOrThrow({
      where: { id: copyId },
      include: { items: { orderBy: { sortOrder: "asc" } } },
    });
    expect(copy).toMatchObject({
      status: "DRAFT",
      ovenMinutes: 90,
      notes: "First try",
      lockVersion: 0,
    });
    expect(copy.ovenRateSnapshot.toString()).toBe("200");
    expect(copy.items.map((i) => [i.recipeVersionId, i.cookiesProduced, i.wasteCount])).toEqual([
      [plan, 12, 0],
      [large, 12, 2],
    ]);
    expect(
      (await prisma.bakingSession.findUniqueOrThrow({ where: { id } })).correctedBySessionId,
    ).toBe(copyId);
    expect(await prisma.bakingSession.count()).toBe(2);
  });
});

describe("the confirm preview and the confirmed view", () => {
  it("previews the deductions at today's WAC, then shows actual vs estimated and the stock used", async () => {
    const id = await draft();
    const draftView = await getSession(id);
    if (!draftView) throw new Error("no session");
    expect(await getConfirmPreview(draftView)).toEqual({
      deductions: [
        {
          ingredientId: eggs,
          name: "Eggs",
          baseUnit: "PIECE",
          qty: "1",
          stockQty: "30",
          avgUnitCost: "60",
          short: false,
        },
        {
          ingredientId: flour,
          name: "Flour",
          baseUnit: "G",
          qty: "1450",
          stockQty: "5000",
          avgUnitCost: "0.8",
          short: false,
        },
      ],
      ingredientCost: "1220",
      ovenCost: "225",
      totalCost: "1445",
      costPerCookie: expect.stringMatching(/^60\.2083/),
    });
    unwrap(await confirm(id));
    // Flour got dearer after confirming: the confirmed numbers stay.
    await buy(admin.id, { ingredientId: flour, newPackSize: "5000", pricePerPack: "10000" });
    const view = await getSession(id);
    expect(view).toMatchObject({
      status: "CONFIRMED",
      confirmedByName: "Confirmer",
      actual: {
        ingredientCost: "1220",
        ovenCost: "225",
        totalCost: "1445",
        costPerCookie: "60.2083",
      },
    });
    expect(view?.actual?.costPerSaleable).toMatch(/^65\.6818/);
    expect(view?.items.map((i) => [i.totalCost, i.actual?.totalCost])).toEqual([
      ["590", "590"],
      ["855", "855"],
    ]);
    expect(
      view?.consumption.map((c) => [c.itemLabel, c.ingredientName, c.deductedQty, c.cost]),
    ).toEqual([
      ["Plan Example · v1", "Eggs", "1", "60"],
      ["Plan Example · v1", "Flour", "550", "440"],
      ["Large · v1", "Flour", "900", "720"],
    ]);
    expect(JSON.parse(JSON.stringify(view))).toEqual(view);

    unwrap(await reverseSession({ sessionId: id, reason: "Wrong tray" }, admin.id));
    const copy = unwrap(await duplicateSession({ sessionId: id }, admin.id)).sessionId;
    expect(await getSession(id)).toMatchObject({
      status: "REVERSED",
      reversalReason: "Wrong tray",
      reversedByName: "Confirmer",
      correctedBySessionId: copy,
    });
    expect((await getSession(copy))?.correctsSessionId).toBe(id);
  });

  it("marks short ingredients and ones with no cost yet", async () => {
    const sugar = await makeIngredient(admin.id, { name: "Sugar" });
    const sweet = await cookieType("Sweet", [{ ingredientId: sugar, qty: "600", unit: "g" }]);
    const id = await draft({
      items: [item(plan, { cookiesProduced: "120", cookieWeightG: "50" }), item(sweet)],
    });
    const view = await getSession(id);
    if (!view) throw new Error("no session");
    const preview = await getConfirmPreview(view);
    expect(preview.deductions.map((d) => [d.name, d.qty, d.short, d.avgUnitCost])).toEqual([
      ["Eggs", "10", false, "60"],
      ["Flour", "5500", true, "0.8"],
      ["Sugar", "600", true, null],
    ]);
  });
});

describe("the M8 actions", () => {
  it("need a session and valid input", async () => {
    const id = await draft();
    useCookie(await signIn(admin.email));
    expect(await actions.confirmBakingSession({ sessionId: id, lockVersion: "0" })).toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
    expect(await actions.confirmBakingSession({ sessionId: id, lockVersion: 0 })).toMatchObject({
      ok: true,
    });
    expect(await actions.reverseBakingSession({ sessionId: id, reason: "  " })).toMatchObject({
      ok: false,
      code: "VALIDATION",
      fieldErrors: { reason: [expect.stringMatching(/reason/)] },
    });
    expect(
      await actions.reverseBakingSession({ sessionId: id, reason: " Wrong   tray " }),
    ).toMatchObject({
      ok: true,
    });
    expect((await prisma.bakingSession.findUniqueOrThrow({ where: { id } })).reversalReason).toBe(
      "Wrong tray",
    );
    expect(await actions.duplicateBakingSession({ sessionId: id })).toMatchObject({ ok: true });
    useCookie(null);
    const error = await actions.confirmBakingSession({ sessionId: id, lockVersion: 0 }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(redirectTarget(error)).toBe("/login");
  });
});

/** Takes eggs out of stock as waste (a manual movement). */
async function changeEggs(qty: string) {
  const { changeStock } = await import("../../helpers/inventory");
  await changeStock(admin.id, {
    ingredientId: eggs,
    kind: "WASTE",
    qty: qty.replace("-", ""),
    unit: "piece",
    reason: "Cracked",
  });
  return { ok: true as const, data: null };
}
