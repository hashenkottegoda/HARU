import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { Decimal } from "@/lib/decimal";
import { dateToDay, dayToDate, startOfBusinessDay } from "@/lib/dates";
import type { BaseUnit } from "@/lib/units";
import { isLowStock, stockValue } from "@/features/inventory/stock.calc";
import { listVersionCosts, type VersionCostRow } from "@/features/recipes/queries";
import type { PriceHistoryFilters, ReportRange } from "./schemas";

// Read-only aggregates for the dashboard (M9) and the reports (M10), from the ledger and the
// session records. Session reports cover confirmed and reversed sessions: reversed ones are
// listed but left out of every total (§6.3). Decimals leave as unrounded strings; the UI rounds
// once, for display. A home bakery's data is small, so reports read whole ranges (no paging) and
// their totals always cover every row.

const dec = (value: Prisma.Decimal) => new Decimal(value.toString());
const exact = (value: Decimal) => value.toFixed();
const ratio = (part: Decimal, whole: Decimal) => (whole.isZero() ? null : exact(part.div(whole)));
const percent = (part: Decimal, whole: Decimal) =>
  whole.isZero() ? null : exact(part.times(100).div(whole));
const sum = (values: readonly Decimal[]) => values.reduce((a, b) => a.plus(b), new Decimal(0));

/** Confirmed and reversed sessions always have their actual costs (a CHECK, D-44). */
function actual(value: Prisma.Decimal | null): Decimal {
  if (value === null) throw new Error("A confirmed session has no actual cost");
  return dec(value);
}

/** Baking days in the range, for `date` columns. */
function bakedOnFilter(range: ReportRange): Prisma.DateTimeFilter {
  return {
    ...(range.from && { gte: dayToDate(range.from) }),
    ...(range.to && { lte: dayToDate(range.to) }),
  };
}

/** The range as instants (Colombo days), for timestamps: [start of `from`, start of the day after `to`). */
function instantRange(range: ReportRange): { gte?: Date; lt?: Date } {
  const after = range.to ? startOfBusinessDay(range.to) : undefined;
  after?.setUTCDate(after.getUTCDate() + 1);
  return {
    ...(range.from && { gte: startOfBusinessDay(range.from) }),
    ...(after && { lt: after }),
  };
}

// ---------------------------------------------------------------------------
// Dashboard (M9)
// ---------------------------------------------------------------------------

export type LowStockRow = {
  id: string;
  name: string;
  baseUnit: BaseUnit;
  stockQty: string;
  lowStockThreshold: string;
};

export type InventorySummary = {
  ingredientCount: number;
  lowStock: LowStockRow[];
  /** Σ stock × WAC over all stock held, archived ingredients included (as report 5). */
  stockValue: string;
};

/** Active ingredients (how many, which are low) and what all the stock held is worth. */
export async function inventorySummary(): Promise<InventorySummary> {
  const all = await db.ingredient.findMany({
    // An ingredient can be archived while it still holds stock; that stock still has a value.
    where: { OR: [{ archivedAt: null }, { stockQty: { gt: 0 } }] },
    orderBy: { nameKey: "asc" },
    select: {
      id: true,
      name: true,
      baseUnit: true,
      stockQty: true,
      avgUnitCost: true,
      lowStockThreshold: true,
      archivedAt: true,
    },
  });
  const rows = all.filter((row) => row.archivedAt === null);
  return {
    ingredientCount: rows.length,
    lowStock: rows
      .filter((row) => isLowStock(dec(row.stockQty), dec(row.lowStockThreshold)))
      .map((row) => ({
        id: row.id,
        name: row.name,
        baseUnit: row.baseUnit,
        stockQty: row.stockQty.toString(),
        lowStockThreshold: row.lowStockThreshold.toString(),
      })),
    stockValue: exact(
      sum(
        all.map((row) =>
          stockValue({
            stockQty: dec(row.stockQty),
            avgUnitCost: row.avgUnitCost && dec(row.avgUnitCost),
          }),
        ),
      ),
    ),
  };
}

/** Confirmed sessions and their cookies in a range of baking days (reversed and drafts left out). */
export async function productionTotals(
  range: ReportRange = {},
): Promise<{ sessions: number; cookies: number }> {
  const result = await db.bakingSession.aggregate({
    where: { status: "CONFIRMED", bakedOn: bakedOnFilter(range) },
    _count: { _all: true },
    _sum: { totalCookies: true },
  });
  return { sessions: result._count._all, cookies: result._sum.totalCookies ?? 0 };
}

// ---------------------------------------------------------------------------
// Session records, shared by reports 2, 3, 4, 6 and 8
// ---------------------------------------------------------------------------

const sessionSelect = {
  id: true,
  bakedOn: true,
  status: true,
  ovenMinutes: true,
  ovenRateSnapshot: true,
  ovenCost: true,
  ingredientCost: true,
  totalCost: true,
  totalCookies: true,
  items: {
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      cookieWeightG: true,
      cookiesProduced: true,
      wasteCount: true,
      factor: true,
      totalCost: true,
      costPerCookie: true,
      recipeVersion: {
        select: {
          versionNumber: true,
          expectedYield: true,
          recipe: { select: { id: true, name: true } },
        },
      },
      costSnapshots: {
        where: { kind: "ESTIMATED" },
        select: { component: true, amount: true, meta: true },
      },
    },
  },
} satisfies Prisma.BakingSessionSelect;

type SessionRecord = Prisma.BakingSessionGetPayload<{ select: typeof sessionSelect }>;
type ItemRecord = SessionRecord["items"][number];

/** Confirmed and reversed sessions baked in the range, newest first. */
function loadSessions(range: ReportRange): Promise<SessionRecord[]> {
  return db.bakingSession.findMany({
    where: { status: { in: ["CONFIRMED", "REVERSED"] }, bakedOn: bakedOnFilter(range) },
    orderBy: [{ bakedOn: "desc" }, { confirmedAt: "desc" }, { id: "desc" }],
    select: sessionSelect,
  });
}

const typeLabel = (item: ItemRecord) =>
  `${item.recipeVersion.recipe.name} v${item.recipeVersion.versionNumber}`;

// ---------------------------------------------------------------------------
// Report 1: ingredient cost per recipe (per version), at today's prices
// ---------------------------------------------------------------------------

/** Every recipe version created in the range, costed at today's prices (§4.6). */
export function recipeCostReport(range: ReportRange): Promise<VersionCostRow[]> {
  return listVersionCosts(instantRange(range));
}

// ---------------------------------------------------------------------------
// Report 2: cost per cookie by type and raw weight (confirmed items)
// ---------------------------------------------------------------------------

export type CookieCostRow = {
  /** Reversed sessions' items are grouped on their own rows, listed but never mixed in (§6.3). */
  reversed: boolean;
  recipeId: string;
  recipeName: string;
  cookieWeightG: string;
  /** Session items baked at this weight. */
  bakes: number;
  cookies: number;
  totalCost: string;
  /** Σ total cost ÷ Σ cookies produced. */
  costPerCookie: string;
  lowestPerCookie: string;
  highestPerCookie: string;
};

/** Actual cost per cookie, by cookie type and weight per cookie; reversed items on their own rows. */
export async function cookieCostReport(range: ReportRange): Promise<CookieCostRow[]> {
  const sessions = await loadSessions(range);
  const groups = new Map<string, { reversed: boolean; item: ItemRecord; items: ItemRecord[] }>();
  for (const session of sessions) {
    const reversed = session.status === "REVERSED";
    for (const item of session.items) {
      const key = `${reversed}:${item.recipeVersion.recipe.id}:${dec(item.cookieWeightG).toFixed()}`;
      const group = groups.get(key) ?? { reversed, item, items: [] };
      group.items.push(item);
      groups.set(key, group);
    }
  }
  const rows = [...groups.values()].map(({ reversed, item, items }) => {
    const total = sum(items.map((entry) => actual(entry.totalCost)));
    const cookies = items.reduce((count, entry) => count + entry.cookiesProduced, 0);
    const perCookie = items.map((entry) => actual(entry.costPerCookie));
    return {
      reversed,
      recipeId: item.recipeVersion.recipe.id,
      recipeName: item.recipeVersion.recipe.name,
      cookieWeightG: dec(item.cookieWeightG).toFixed(),
      bakes: items.length,
      cookies,
      totalCost: exact(total),
      costPerCookie: exact(total.div(cookies)),
      lowestPerCookie: exact(Decimal.min(...perCookie)),
      highestPerCookie: exact(Decimal.max(...perCookie)),
    };
  });
  rows.sort(
    (a, b) =>
      a.recipeName.localeCompare(b.recipeName) ||
      new Decimal(a.cookieWeightG).comparedTo(b.cookieWeightG) ||
      Number(a.reversed) - Number(b.reversed),
  );
  return rows;
}

// ---------------------------------------------------------------------------
// Reports 3 and 4: cost and oven cost per session
// ---------------------------------------------------------------------------

export type SessionCostRow = {
  id: string;
  bakedOn: string;
  reversed: boolean;
  cookieTypes: string[];
  cookies: number;
  ovenMinutes: number;
  ovenRate: string;
  ingredientCost: string;
  ovenCost: string;
  totalCost: string;
  costPerCookie: string;
  ovenPerCookie: string;
};

export type SessionCostTotals = {
  sessions: number;
  cookies: number;
  ovenMinutes: number;
  ingredientCost: string;
  ovenCost: string;
  totalCost: string;
  costPerCookie: string | null;
  ovenPerCookie: string | null;
};

export type SessionCostReport = { rows: SessionCostRow[]; totals: SessionCostTotals };

/** Each session's actual costs; totals over confirmed sessions only. */
export async function sessionCostReport(range: ReportRange): Promise<SessionCostReport> {
  const sessions = await loadSessions(range);
  const rows = sessions.map((session) => {
    const cookies = session.totalCookies ?? 0;
    const ovenCost = actual(session.ovenCost);
    const totalCost = actual(session.totalCost);
    return {
      id: session.id,
      bakedOn: dateToDay(session.bakedOn),
      reversed: session.status === "REVERSED",
      cookieTypes: session.items.map(typeLabel),
      cookies,
      ovenMinutes: session.ovenMinutes,
      ovenRate: session.ovenRateSnapshot.toString(),
      ingredientCost: exact(actual(session.ingredientCost)),
      ovenCost: exact(ovenCost),
      totalCost: exact(totalCost),
      costPerCookie: exact(totalCost.div(cookies)),
      ovenPerCookie: exact(ovenCost.div(cookies)),
    };
  });
  const counted = rows.filter((row) => !row.reversed);
  const cookies = counted.reduce((count, row) => count + row.cookies, 0);
  const ovenCost = sum(counted.map((row) => new Decimal(row.ovenCost)));
  const totalCost = sum(counted.map((row) => new Decimal(row.totalCost)));
  return {
    rows,
    totals: {
      sessions: counted.length,
      cookies,
      ovenMinutes: counted.reduce((minutes, row) => minutes + row.ovenMinutes, 0),
      ingredientCost: exact(sum(counted.map((row) => new Decimal(row.ingredientCost)))),
      ovenCost: exact(ovenCost),
      totalCost: exact(totalCost),
      costPerCookie: ratio(totalCost, new Decimal(cookies)),
      ovenPerCookie: ratio(ovenCost, new Decimal(cookies)),
    },
  };
}

// ---------------------------------------------------------------------------
// Report 5: ingredient consumption and remaining stock
// ---------------------------------------------------------------------------

export type ConsumptionReportRow = {
  id: string;
  name: string;
  baseUnit: BaseUnit;
  archived: boolean;
  /** Deducted by confirmed sessions baked in the range. */
  bakingQty: string;
  bakingCost: string;
  /** Recorded as waste in the range. */
  wasteQty: string;
  wasteValue: string;
  /** Now, not at the end of the range. */
  stockQty: string;
  avgUnitCost: string | null;
  stockValue: string;
  isLow: boolean;
};

export type ConsumptionReport = {
  rows: ConsumptionReportRow[];
  totals: { bakingCost: string; wasteValue: string; stockValue: string };
};

/** What each ingredient's baking and waste used in the range, and its stock now. */
export async function consumptionReport(range: ReportRange): Promise<ConsumptionReport> {
  const [used, wasted] = await Promise.all([
    db.bakingConsumption.findMany({
      where: {
        bakingSessionItem: {
          bakingSession: { status: "CONFIRMED", bakedOn: bakedOnFilter(range) },
        },
      },
      select: { ingredientId: true, deductedQty: true, cost: true },
    }),
    db.stockMovement.findMany({
      where: { type: "WASTE", occurredAt: instantRange(range) },
      select: { ingredientId: true, qtyDelta: true, valueDelta: true },
    }),
  ]);
  const touched = new Set([...used, ...wasted].map((row) => row.ingredientId));
  const ingredients = await db.ingredient.findMany({
    where: { OR: [{ archivedAt: null }, { id: { in: [...touched] } }] },
    orderBy: { nameKey: "asc" },
    select: {
      id: true,
      name: true,
      baseUnit: true,
      stockQty: true,
      avgUnitCost: true,
      lowStockThreshold: true,
      archivedAt: true,
    },
  });
  const total = <T extends { ingredientId: string }>(
    rows: readonly T[],
    id: string,
    pick: (row: T) => Decimal,
  ) => sum(rows.filter((row) => row.ingredientId === id).map(pick));

  const rows = ingredients.map((ingredient) => {
    const stock = {
      stockQty: dec(ingredient.stockQty),
      avgUnitCost: ingredient.avgUnitCost && dec(ingredient.avgUnitCost),
    };
    return {
      id: ingredient.id,
      name: ingredient.name,
      baseUnit: ingredient.baseUnit,
      archived: ingredient.archivedAt !== null,
      bakingQty: exact(total(used, ingredient.id, (row) => dec(row.deductedQty))),
      bakingCost: exact(total(used, ingredient.id, (row) => dec(row.cost))),
      // Waste movements are negative.
      wasteQty: exact(total(wasted, ingredient.id, (row) => dec(row.qtyDelta).neg())),
      wasteValue: exact(total(wasted, ingredient.id, (row) => dec(row.valueDelta).neg())),
      stockQty: ingredient.stockQty.toString(),
      avgUnitCost: ingredient.avgUnitCost?.toString() ?? null,
      stockValue: exact(stockValue(stock)),
      isLow:
        !ingredient.archivedAt && isLowStock(stock.stockQty, dec(ingredient.lowStockThreshold)),
    };
  });
  return {
    rows,
    totals: {
      bakingCost: exact(sum(rows.map((row) => new Decimal(row.bakingCost)))),
      wasteValue: exact(sum(rows.map((row) => new Decimal(row.wasteValue)))),
      stockValue: exact(sum(rows.map((row) => new Decimal(row.stockValue)))),
    },
  };
}

// ---------------------------------------------------------------------------
// Report 6: production quantities and waste
// ---------------------------------------------------------------------------

export type ProductionRow = {
  sessionId: string;
  itemId: string;
  bakedOn: string;
  reversed: boolean;
  cookieType: string;
  cookieWeightG: string;
  produced: number;
  waste: number;
  saleable: number;
  /** Waste ÷ produced × 100. */
  wastePercent: string;
  /** The version's expected yield × the item's scaling factor. */
  expected: string;
  /** Produced − expected. */
  variance: string;
};

export type ProductionTotals = {
  produced: number;
  waste: number;
  saleable: number;
  wastePercent: string | null;
  expected: string;
  variance: string;
};

export type ProductionReport = { rows: ProductionRow[]; totals: ProductionTotals };

/** Cookies produced, wasted and saleable per item, against the recipe's expected yield. */
export async function productionReport(range: ReportRange): Promise<ProductionReport> {
  const sessions = await loadSessions(range);
  const rows = sessions.flatMap((session) =>
    session.items.map((item) => {
      const expected = dec(item.factor).times(item.recipeVersion.expectedYield);
      return {
        sessionId: session.id,
        itemId: item.id,
        bakedOn: dateToDay(session.bakedOn),
        reversed: session.status === "REVERSED",
        cookieType: typeLabel(item),
        cookieWeightG: dec(item.cookieWeightG).toFixed(),
        produced: item.cookiesProduced,
        waste: item.wasteCount,
        saleable: item.cookiesProduced - item.wasteCount,
        wastePercent: exact(new Decimal(item.wasteCount).times(100).div(item.cookiesProduced)),
        expected: exact(expected),
        variance: exact(new Decimal(item.cookiesProduced).minus(expected)),
      };
    }),
  );
  const counted = rows.filter((row) => !row.reversed);
  const produced = counted.reduce((count, row) => count + row.produced, 0);
  const waste = counted.reduce((count, row) => count + row.waste, 0);
  const expected = sum(counted.map((row) => new Decimal(row.expected)));
  return {
    rows,
    totals: {
      produced,
      waste,
      saleable: produced - waste,
      wastePercent: percent(new Decimal(waste), new Decimal(produced)),
      expected: exact(expected),
      variance: exact(new Decimal(produced).minus(expected)),
    },
  };
}

// ---------------------------------------------------------------------------
// Report 7: historical costs and price changes
// ---------------------------------------------------------------------------

export type PurchasePriceRow = {
  id: string;
  ingredientId: string;
  ingredientName: string;
  baseUnit: BaseUnit;
  purchasedOn: string;
  packSize: string;
  packLabel: string;
  packs: number;
  pricePerPack: string;
  /** Price per base unit (g, ml or piece). */
  unitCost: string;
  /** Against the previous purchase of the same pack size that wasn't reversed, in %; null for the first. */
  changePercent: string | null;
  reversed: boolean;
};

export type WacChangeRow = {
  movementId: string;
  ingredientId: string;
  ingredientName: string;
  baseUnit: BaseUnit;
  type: string;
  occurredAt: string;
  /** Null for the ingredient's first movement. */
  before: string | null;
  after: string;
  changePercent: string | null;
};

export type PriceHistoryReport = { purchases: PurchasePriceRow[]; wacChanges: WacChangeRow[] };

/** Purchase prices per pack size over time, and every change of an ingredient's average cost. */
export async function priceHistoryReport(
  filters: PriceHistoryFilters,
): Promise<PriceHistoryReport> {
  const [purchases, wacChanges] = await Promise.all([purchasePrices(filters), wacHistory(filters)]);
  return { purchases, wacChanges };
}

async function purchasePrices(filters: PriceHistoryFilters): Promise<PurchasePriceRow[]> {
  // Earlier purchases too, so the first one in the range has something to compare with.
  const purchases = await db.ingredientPurchase.findMany({
    where: {
      ingredientId: filters.ingredient,
      ...(filters.to && { purchasedOn: { lte: dayToDate(filters.to) } }),
    },
    orderBy: [{ purchasedOn: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      ingredientId: true,
      purchaseOptionId: true,
      ingredient: { select: { name: true, baseUnit: true } },
      purchasedOn: true,
      packSize: true,
      packLabel: true,
      packs: true,
      pricePerPack: true,
    },
  });
  const reversals = await db.stockMovement.findMany({
    where: {
      type: "PURCHASE",
      sourceType: "PURCHASE",
      sourceId: { in: purchases.map((purchase) => purchase.id) },
      reversedBy: { isNot: null },
    },
    select: { sourceId: true },
  });
  const reversed = new Set(reversals.map((movement) => movement.sourceId));
  // Prices are compared per purchase option ("per option over time", M10): a small bag bought
  // between two sacks is not a price change of the sack.
  const previous = new Map<string, Decimal>();
  const rows: PurchasePriceRow[] = [];
  for (const purchase of purchases) {
    const unitCost = dec(purchase.pricePerPack).div(dec(purchase.packSize));
    const option =
      purchase.purchaseOptionId ??
      `${purchase.ingredientId}:${dec(purchase.packSize).toFixed()}:${purchase.packLabel}`;
    const before = previous.get(option);
    const isReversed = reversed.has(purchase.id);
    if (!isReversed) previous.set(option, unitCost);
    const day = dateToDay(purchase.purchasedOn);
    if (filters.from && day < filters.from) continue;
    rows.push({
      id: purchase.id,
      ingredientId: purchase.ingredientId,
      ingredientName: purchase.ingredient.name,
      baseUnit: purchase.ingredient.baseUnit,
      purchasedOn: day,
      packSize: purchase.packSize.toString(),
      packLabel: purchase.packLabel,
      packs: purchase.packs,
      pricePerPack: purchase.pricePerPack.toString(),
      unitCost: exact(unitCost),
      changePercent: before ? percent(unitCost.minus(before), before) : null,
      reversed: isReversed,
    });
  }
  return rows.reverse();
}

type WacRecord = {
  id: string;
  ingredient_id: string;
  name: string;
  base_unit: BaseUnit;
  type: string;
  occurred_at: Date;
  before: Prisma.Decimal | null;
  after: Prisma.Decimal;
};

/** The ledger's average-cost changes (§4.5), in ledger order per ingredient, newest first. */
async function wacHistory(filters: PriceHistoryFilters): Promise<WacChangeRow[]> {
  const { gte = null, lt = null } = instantRange(filters);
  const ingredient = filters.ingredient ?? null;
  // A window function needs SQL: each movement's average cost before it is the previous
  // movement's avg_unit_cost_after, in the ledger's replay order (occurred_at, id).
  const records = await db.$queryRaw<WacRecord[]>`
    SELECT h.* FROM (
      SELECT m.id, m.ingredient_id, i.name, i.base_unit::text AS base_unit, m.type::text AS type,
        m.occurred_at,
        LAG(m.avg_unit_cost_after) OVER (
          PARTITION BY m.ingredient_id ORDER BY m.occurred_at, m.id
        ) AS before,
        m.avg_unit_cost_after AS after
      FROM stock_movements m
      JOIN ingredients i ON i.id = m.ingredient_id
      WHERE (${ingredient}::text IS NULL OR m.ingredient_id = ${ingredient}::text)
    ) h
    WHERE h.before IS DISTINCT FROM h.after
      AND (${gte}::timestamptz IS NULL OR h.occurred_at >= ${gte}::timestamptz)
      AND (${lt}::timestamptz IS NULL OR h.occurred_at < ${lt}::timestamptz)
    ORDER BY h.occurred_at DESC, h.id DESC`;
  return records.map((record) => {
    const after = dec(record.after);
    const before = record.before && dec(record.before);
    return {
      movementId: record.id,
      ingredientId: record.ingredient_id,
      ingredientName: record.name,
      baseUnit: record.base_unit,
      type: record.type,
      occurredAt: record.occurred_at.toISOString(),
      before: before && exact(before),
      after: exact(after),
      changePercent: before ? percent(after.minus(before), before) : null,
    };
  });
}

// ---------------------------------------------------------------------------
// Report 8: estimated vs actual production cost
// ---------------------------------------------------------------------------

export type CostVarianceRow = {
  sessionId: string;
  itemId: string;
  bakedOn: string;
  reversed: boolean;
  recipeId: string;
  cookieType: string;
  /** The last draft estimate (ingredients + oven share). */
  estimated: string;
  actual: string;
  /** Actual − estimated. */
  variance: string;
  variancePercent: string | null;
  /** False when the estimate left out ingredients without a price. */
  estimateComplete: boolean;
};

export type CostVarianceTotals = {
  items: number;
  estimated: string;
  actual: string;
  variance: string;
  variancePercent: string | null;
};

export type CostVarianceReport = {
  rows: CostVarianceRow[];
  byType: (CostVarianceTotals & { recipeId: string; recipeName: string })[];
  totals: CostVarianceTotals;
};

function varianceTotals(rows: readonly CostVarianceRow[]): CostVarianceTotals {
  const estimated = sum(rows.map((row) => new Decimal(row.estimated)));
  const actualTotal = sum(rows.map((row) => new Decimal(row.actual)));
  const variance = actualTotal.minus(estimated);
  return {
    items: rows.length,
    estimated: exact(estimated),
    actual: exact(actualTotal),
    variance: exact(variance),
    variancePercent: percent(variance, estimated),
  };
}

/** Each confirmed item's estimate against its actual cost, per item and per cookie type. */
export async function costVarianceReport(range: ReportRange): Promise<CostVarianceReport> {
  const sessions = await loadSessions(range);
  const rows = sessions.flatMap((session) =>
    session.items.map((item) => {
      const estimated = sum(item.costSnapshots.map((snapshot) => dec(snapshot.amount)));
      const actualCost = actual(item.totalCost);
      const ingredient = item.costSnapshots.find((s) => s.component === "INGREDIENT");
      const meta = ingredient?.meta as { complete?: unknown } | null | undefined;
      const variance = actualCost.minus(estimated);
      return {
        sessionId: session.id,
        itemId: item.id,
        bakedOn: dateToDay(session.bakedOn),
        reversed: session.status === "REVERSED",
        recipeId: item.recipeVersion.recipe.id,
        cookieType: typeLabel(item),
        estimated: exact(estimated),
        actual: exact(actualCost),
        variance: exact(variance),
        variancePercent: percent(variance, estimated),
        estimateComplete: meta?.complete !== false,
      };
    }),
  );
  const counted = rows.filter((row) => !row.reversed);
  const types = new Map<string, { recipeName: string; rows: CostVarianceRow[] }>();
  for (const session of sessions) {
    if (session.status !== "CONFIRMED") continue;
    for (const item of session.items) {
      const id = item.recipeVersion.recipe.id;
      types.set(id, { recipeName: item.recipeVersion.recipe.name, rows: [] });
    }
  }
  for (const row of counted) types.get(row.recipeId)?.rows.push(row);
  return {
    rows,
    byType: [...types.entries()]
      .map(([recipeId, type]) => ({
        recipeId,
        recipeName: type.recipeName,
        ...varianceTotals(type.rows),
      }))
      .sort((a, b) => a.recipeName.localeCompare(b.recipeName)),
    totals: varianceTotals(counted),
  };
}
