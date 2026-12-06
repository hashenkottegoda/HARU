// M9 + M10: the dashboard figures and the eight reports against one fixture whose numbers are
// worked out by hand below, and reconciled with the ledger and the session records.
//
// Flour (g): bought 5,000 g for Rs. 4,000 on 10-01 (0.80/g). Eggs: 30 for Rs. 1,800 (Rs. 60).
// S1 (10-15) is drafted at that price: Plan 12 × 50 g (550 g flour + 1 egg) and Large 12 × 75 g
// (900 g flour, 2 wasted), 90 min at Rs. 150. Estimates: Plan 440 + 60 + oven 90 = 590,
// Large 720 + oven 135 = 855.
// Then flour 5,000 g for Rs. 4,500 on 10-10 (0.90/g → WAC 0.85), and 1,000 g for Rs. 2,000 on
// 10-12, reversed (WAC back to 0.85). S1 is confirmed at 0.85: Plan 467.50 + 60 + 90 = 617.50,
// Large 765 + 135 = 900; session 1,517.50 for 24 cookies.
// S2 (10-16): Plan 24 × 50 g (factor 2, 3 wasted), 60 min: 935 + 120 + 150 = 1,205 (estimate
// the same). S3 (10-17): Large 12 × 75 g, 30 min, confirmed (765 + 75 = 840) then reversed.
// S4 is a draft and S5 a cancelled draft: neither appears anywhere. 100 g of flour is wasted.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createDraftSchema, type CreateDraftFormInput } from "@/features/baking/schemas";
import {
  cancelDraft,
  confirmSession,
  createDraft,
  reverseSession,
} from "@/features/baking/service";
import { reversePurchaseSchema } from "@/features/inventory/schemas";
import { reversePurchase } from "@/features/inventory/service";
import {
  consumptionReport,
  cookieCostReport,
  costVarianceReport,
  inventorySummary,
  priceHistoryReport,
  productionReport,
  productionTotals,
  recipeCostReport,
  sessionCostReport,
} from "@/features/reports/queries";
import { priceHistoryFiltersSchema, reportRangeSchema } from "@/features/reports/schemas";
import { createCookieType } from "@/features/recipes/service";
import { Decimal } from "@haru/domain/decimal";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin } from "../../helpers/auth";
import { buy, changeStock, expectLedgerReplays, makeIngredient } from "../../helpers/inventory";
import { cookieTypeInput } from "../../helpers/recipes";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prisma = createTestPrisma();
let adminId: string;
let flour: string;
let eggs: string;
let plan: { recipeId: string; versionId: string };
let large: { recipeId: string; versionId: string };
const sessions = {} as Record<"s1" | "s2" | "s3" | "s4" | "s5", string>;

function unwrap<T>(result: { ok: true; data: T } | { ok: false; code: string; message: string }) {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.data;
}

type Item = CreateDraftFormInput["items"][number];
async function draft(bakedOn: string, minutes: number, items: Item[]) {
  const input = createDraftSchema.parse({
    idempotencyKey: randomUUID(),
    bakedOn,
    ovenHours: String(Math.floor(minutes / 60)),
    ovenMinutes: String(minutes % 60),
    items,
  } satisfies CreateDraftFormInput);
  return unwrap(await createDraft(input, adminId)).sessionId;
}
const confirm = async (sessionId: string) =>
  unwrap(await confirmSession({ sessionId, lockVersion: 0 }, adminId));

/** Exact decimals compared by value, so "617.5" and "617.5000" are equal. */
const same = (actual: string | null, expected: string) =>
  expect(actual !== null && new Decimal(actual).eq(expected), `${actual} = ${expected}`).toBe(true);

beforeAll(async () => {
  await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, recipe_calculations, cost_snapshots, baking_sessions, baking_session_items, baking_consumption, ingredients, purchase_options, ingredient_purchases, stock_movements, settings CASCADE`;
  adminId = (await newAdmin({ name: "Reporter" })).id;
  flour = await makeIngredient(adminId, {
    name: "Flour",
    category: "FLOUR_GRAIN",
    lowStockThreshold: "8000",
  });
  eggs = await makeIngredient(adminId, {
    name: "Eggs",
    category: "EGG",
    baseUnit: "PIECE",
    gramsPerUnit: "50",
    lowStockThreshold: "10",
  });
  await buy(adminId, { ingredientId: flour, newPackSize: "5000", pricePerPack: "4000" });
  await buy(adminId, {
    ingredientId: eggs,
    newPackSize: "30",
    newPackUnit: "piece",
    pricePerPack: "1800",
  });
  plan = unwrap(
    await createCookieType(
      cookieTypeInput(
        [
          { ingredientId: flour, qty: "550", unit: "g" },
          { ingredientId: eggs, qty: "1", unit: "piece" },
        ],
        { name: "Plan Example" },
      ),
      adminId,
    ),
  );
  large = unwrap(
    await createCookieType(
      cookieTypeInput([{ ingredientId: flour, qty: "900", unit: "g" }], {
        name: "Large",
        standardCookieWeightG: "75",
      }),
      adminId,
    ),
  );
  const planItem = (cookies: string, waste = "0"): Item => ({
    recipeVersionId: plan.versionId,
    cookieWeightG: "50",
    cookiesProduced: cookies,
    wasteCount: waste,
  });
  const largeItem = (waste = "0"): Item => ({
    recipeVersionId: large.versionId,
    cookieWeightG: "75",
    cookiesProduced: "12",
    wasteCount: waste,
  });

  sessions.s1 = await draft("2026-10-15", 90, [planItem("12"), largeItem("2")]);
  await buy(adminId, {
    ingredientId: flour,
    newPackSize: "5000",
    pricePerPack: "4500",
    purchasedOn: "2026-10-10",
  });
  const mistake = await buy(adminId, {
    ingredientId: flour,
    newPackSize: "1000",
    pricePerPack: "2000",
    purchasedOn: "2026-10-12",
  });
  unwrap(
    await reversePurchase(
      reversePurchaseSchema.parse({ purchaseId: mistake.purchaseId, reason: "Wrong price" }),
      adminId,
    ),
  );
  await confirm(sessions.s1);
  sessions.s2 = await draft("2026-10-16", 60, [planItem("24", "3")]);
  await confirm(sessions.s2);
  sessions.s3 = await draft("2026-10-17", 30, [largeItem()]);
  await confirm(sessions.s3);
  unwrap(await reverseSession({ sessionId: sessions.s3, reason: "Recorded twice" }, adminId));
  sessions.s4 = await draft("2026-10-18", 30, [planItem("12")]);
  sessions.s5 = await draft("2026-10-18", 30, [largeItem()]);
  unwrap(await cancelDraft({ sessionId: sessions.s5, lockVersion: 0 }, adminId));
  await changeStock(adminId, {
    ingredientId: flour,
    kind: "WASTE",
    qty: "100",
    unit: "g",
    reason: "Spilled",
  });
});
afterAll(async () => {
  await prisma.$disconnect();
});

const all = reportRangeSchema.parse({});

describe("the fixture", () => {
  it("replays from the ledger", async () => {
    expect(await expectLedgerReplays(prisma)).toBe(2);
  });
});

describe("dashboard (M9)", () => {
  it("counts active ingredients, lists the low ones and values the stock", async () => {
    const summary = await inventorySummary();
    expect(summary.ingredientCount).toBe(2);
    // Flour: 10,000 − 1,450 − 1,100 − 900 + 900 − 100 = 7,350 g (< 8,000). Eggs: 27 (≥ 10).
    expect(summary.lowStock.map((row) => [row.name, row.stockQty])).toEqual([["Flour", "7350"]]);
    // 7,350 × 0.85 + 27 × 60 = 6,247.50 + 1,620.
    same(summary.stockValue, "7867.5");
    // A direct query over the same rows.
    const [direct] = await prisma.$queryRaw<{ value: string }[]>`
      SELECT SUM(ROUND(stock_qty * COALESCE(avg_unit_cost, 0), 4))::text AS value
      FROM ingredients WHERE archived_at IS NULL`;
    same(summary.stockValue, direct?.value ?? "");
  });

  it("counts confirmed sessions and their cookies only (reversed, drafts and cancelled left out)", async () => {
    expect(await productionTotals()).toEqual({ sessions: 2, cookies: 48 });
    expect(await productionTotals({ from: "2026-10-16", to: "2026-10-31" })).toEqual({
      sessions: 1,
      cookies: 24,
    });
    const direct = await prisma.bakingSessionItem.aggregate({
      where: { bakingSession: { status: "CONFIRMED" } },
      _sum: { cookiesProduced: true },
    });
    expect(direct._sum.cookiesProduced).toBe(48);
  });
});

describe("report 1: ingredient cost per recipe", () => {
  it("costs every version at today's prices", async () => {
    const rows = await recipeCostReport(all);
    expect(rows.map((row) => `${row.recipeName} v${row.versionNumber}`)).toEqual([
      "Large v1",
      "Plan Example v1",
    ]);
    const [largeRow, planRow] = rows;
    // Large: 900 × 0.85 = 765, ÷ 900 g × 75 g = 63.75. Plan: 467.50 + 60 = 527.50, ÷ 600 × 50.
    same(largeRow?.cost.recipeCost ?? null, "765");
    same(largeRow?.cost.costPerCookie ?? null, "63.75");
    same(planRow?.cost.recipeCost ?? null, "527.5");
    expect(planRow?.cost.costPerCookie.startsWith("43.958333")).toBe(true);
    expect(planRow?.isCurrent).toBe(true);
  });

  it("filters by the day a version was created", async () => {
    expect(await recipeCostReport({ from: "2099-01-01" })).toEqual([]);
  });
});

describe("report 2: cost per cookie by type and weight", () => {
  it("groups confirmed items, listing the reversed session's on its own row", async () => {
    const rows = await cookieCostReport(all);
    expect(
      rows.map((row) => [row.recipeName, row.cookieWeightG, row.bakes, row.cookies, row.reversed]),
    ).toEqual([
      ["Large", "75", 1, 12, false],
      ["Large", "75", 1, 12, true],
      ["Plan Example", "50", 2, 36, false],
    ]);
    const [largeRow, , planRow] = rows;
    same(largeRow?.costPerCookie ?? null, "75");
    // (617.50 + 1,205) ÷ 36 = 50.625; per item 51.4583 (S1) and 50.2083 (S2), as stored.
    same(planRow?.totalCost ?? null, "1822.5");
    same(planRow?.costPerCookie ?? null, "50.625");
    same(planRow?.lowestPerCookie ?? null, "50.2083");
    same(planRow?.highestPerCookie ?? null, "51.4583");
  });
});

describe("reports 3 and 4: cost and oven cost per session", () => {
  it("lists confirmed and reversed sessions, totalling the confirmed ones", async () => {
    const report = await sessionCostReport(all);
    expect(report.rows.map((row) => [row.bakedOn, row.reversed])).toEqual([
      ["2026-10-17", true],
      ["2026-10-16", false],
      ["2026-10-15", false],
    ]);
    const s1 = report.rows[2];
    same(s1?.ingredientCost ?? null, "1292.5");
    same(s1?.ovenCost ?? null, "225");
    same(s1?.totalCost ?? null, "1517.5");
    same(s1?.ovenPerCookie ?? null, "9.375");
    same(report.rows[0]?.totalCost ?? null, "840");

    expect(report.totals).toMatchObject({ sessions: 2, cookies: 48, ovenMinutes: 150 });
    same(report.totals.ingredientCost, "2347.5");
    same(report.totals.ovenCost, "375");
    same(report.totals.totalCost, "2722.5");
    same(report.totals.costPerCookie, "56.71875");
    same(report.totals.ovenPerCookie, "7.8125");
  });

  it("reconciles with the session records and the oven snapshots", async () => {
    const report = await sessionCostReport(all);
    const direct = await prisma.bakingSession.aggregate({
      where: { status: "CONFIRMED" },
      _sum: { totalCost: true, ovenCost: true },
    });
    same(report.totals.totalCost, direct._sum.totalCost?.toString() ?? "");
    same(report.totals.ovenCost, direct._sum.ovenCost?.toString() ?? "");
  });

  it("keeps to the range", async () => {
    const report = await sessionCostReport({ from: "2026-10-16", to: "2026-10-17" });
    expect(report.rows.map((row) => row.bakedOn)).toEqual(["2026-10-17", "2026-10-16"]);
    expect(report.totals.sessions).toBe(1);
    same(report.totals.totalCost, "1205");
  });
});

describe("report 5: ingredient consumption and remaining stock", () => {
  it("sums what confirmed baking and waste used, and the stock now", async () => {
    const report = await consumptionReport(all);
    const byName = Object.fromEntries(report.rows.map((row) => [row.name, row]));
    // Flour: S1 1,450 g + S2 1,100 g at 0.85 (S3 reversed). Eggs: 1 + 2 at Rs. 60.
    same(byName.Flour?.bakingQty ?? null, "2550");
    same(byName.Flour?.bakingCost ?? null, "2167.5");
    same(byName.Flour?.wasteQty ?? null, "100");
    same(byName.Flour?.wasteValue ?? null, "85");
    same(byName.Flour?.stockQty ?? null, "7350");
    expect(byName.Flour?.isLow).toBe(true);
    same(byName.Eggs?.bakingQty ?? null, "3");
    same(byName.Eggs?.bakingCost ?? null, "180");
    same(byName.Eggs?.wasteQty ?? null, "0");
    same(report.totals.stockValue, "7867.5");
    same(report.totals.wasteValue, "85");
  });

  it("reconciles baking cost with the ledger and the sessions' ingredient costs", async () => {
    const report = await consumptionReport(all);
    const [ledger] = await prisma.$queryRaw<{ value: string }[]>`
      SELECT (-SUM(m.value_delta))::text AS value
      FROM stock_movements m
      JOIN baking_sessions s ON s.id = m.source_id
      WHERE m.type = 'BAKING_CONSUMPTION' AND s.status = 'CONFIRMED'`;
    same(report.totals.bakingCost, ledger?.value ?? "");
    same(report.totals.bakingCost, (await sessionCostReport(all)).totals.ingredientCost);
  });

  it("keeps baking to the range of baking days", async () => {
    const report = await consumptionReport({ from: "2026-10-16", to: "2026-10-16" });
    const flourRow = report.rows.find((row) => row.name === "Flour");
    same(flourRow?.bakingQty ?? null, "1100");
    same(report.totals.bakingCost, "1055");
  });
});

describe("report 6: production quantities and waste", () => {
  it("lists every item against its expected yield and totals the confirmed ones", async () => {
    const report = await productionReport(all);
    expect(
      report.rows.map((row) => [
        row.bakedOn,
        row.cookieType,
        row.produced,
        row.waste,
        row.reversed,
      ]),
    ).toEqual([
      ["2026-10-17", "Large v1", 12, 0, true],
      ["2026-10-16", "Plan Example v1", 24, 3, false],
      ["2026-10-15", "Plan Example v1", 12, 0, false],
      ["2026-10-15", "Large v1", 12, 2, false],
    ]);
    // S2 is factor 2: 12 × 2 = 24 expected.
    same(report.rows[1]?.expected ?? null, "24");
    same(report.rows[1]?.wastePercent ?? null, "12.5");
    expect(report.totals).toMatchObject({ produced: 48, waste: 5, saleable: 43 });
    same(report.totals.expected, "48");
    same(report.totals.variance, "0");
    expect(report.totals.wastePercent?.startsWith("10.41666")).toBe(true);
  });
});

describe("report 7: historical costs and price changes", () => {
  it("lists purchase prices, newest first, with the change from the last one kept", async () => {
    const report = await priceHistoryReport(priceHistoryFiltersSchema.parse({}));
    expect(
      report.purchases.map((row) => [row.ingredientName, row.purchasedOn, row.reversed]),
    ).toEqual([
      ["Flour", "2026-10-12", true],
      ["Flour", "2026-10-10", false],
      // Same day: the eggs were recorded after the flour.
      ["Eggs", "2026-10-01", false],
      ["Flour", "2026-10-01", false],
    ]);
    const [mistake, second, , first] = report.purchases;
    same(first?.unitCost ?? null, "0.8");
    expect(first?.changePercent).toBeNull();
    same(second?.changePercent ?? null, "12.5");
    // The first 1 kg pack: nothing of that pack size to compare with (prices compare per option).
    same(mistake?.unitCost ?? null, "2");
    expect(mistake?.changePercent).toBeNull();
  });

  it("starts the comparison before the range and narrows to one ingredient", async () => {
    const report = await priceHistoryReport(
      priceHistoryFiltersSchema.parse({ from: "2026-10-05", ingredient: flour }),
    );
    expect(report.purchases.map((row) => row.purchasedOn)).toEqual(["2026-10-12", "2026-10-10"]);
    same(report.purchases[1]?.changePercent ?? null, "12.5");
  });

  it("lists every average-cost change from the ledger", async () => {
    const report = await priceHistoryReport(priceHistoryFiltersSchema.parse({ ingredient: flour }));
    // Oldest first: bought at 0.80, then 0.85, the mistake (10,500 / 11,000), its reversal.
    const changes = report.wacChanges.toReversed();
    expect(changes.map((row) => row.type)).toEqual([
      "PURCHASE",
      "PURCHASE",
      "PURCHASE",
      "REVERSAL",
    ]);
    expect(changes[0]?.before).toBeNull();
    same(changes[0]?.after ?? null, "0.8");
    same(changes[1]?.after ?? null, "0.85");
    same(changes[2]?.after ?? null, "0.95454545");
    same(changes[3]?.after ?? null, "0.85");
    // Baking, waste and the session reversal never change the average (§4.5).
    // 3 purchases, 1 purchase reversal, 4 deductions (S1 has two items), 1 session reversal, waste.
    const direct = await prisma.stockMovement.count({ where: { ingredientId: flour } });
    expect(direct).toBe(10);
    // Today's range holds them all; a past range none (movements are dated when recorded).
    expect(
      (await priceHistoryReport(priceHistoryFiltersSchema.parse({ to: "2026-01-01" }))).wacChanges,
    ).toEqual([]);
  });
});

describe("report 8: estimated vs actual production cost", () => {
  it("compares each item's last estimate with its actual cost", async () => {
    const report = await costVarianceReport(all);
    const counted = report.rows.filter((row) => !row.reversed);
    expect(
      counted.map((row) => [row.bakedOn, row.cookieType, row.estimated, row.actual, row.variance]),
    ).toEqual([
      ["2026-10-16", "Plan Example v1", "1205", "1205", "0"],
      ["2026-10-15", "Plan Example v1", "590", "617.5", "27.5"],
      ["2026-10-15", "Large v1", "855", "900", "45"],
    ]);
    expect(report.rows.filter((row) => row.reversed)).toHaveLength(1);
    expect(report.totals).toMatchObject({ items: 3, estimated: "2650", actual: "2722.5" });
    same(report.totals.variance, "72.5");
    expect(report.totals.variancePercent?.startsWith("2.735849")).toBe(true);
    expect(
      report.byType.map((row) => [row.recipeName, row.estimated, row.actual, row.variance]),
    ).toEqual([
      ["Large", "855", "900", "45"],
      ["Plan Example", "1795", "1822.5", "27.5"],
    ]);
  });

  it("reconciles the actual total with the sessions'", async () => {
    same(
      (await costVarianceReport(all)).totals.actual,
      (await sessionCostReport(all)).totals.totalCost,
    );
  });
});
