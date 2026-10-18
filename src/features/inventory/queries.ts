import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { Decimal, SCALE, toDbString } from "@/lib/decimal";
import { dateToDay, startOfBusinessDay } from "@/lib/dates";
import type { BaseUnit } from "@/lib/units";
import type { Category, IngredientFilters, MovementFilters, MovementType } from "./schemas";
import { estimateUnitCost, isLowStock, stockValue, type UnitCostSource } from "./stock.calc";

// Reads for the inventory pages. Every Decimal leaves here as a string (ARCH §3.2, risk 5):
// Prisma's Decimal can't cross into client components.

const str = (value: Prisma.Decimal) => value.toString();
const dec = (value: Prisma.Decimal) => new Decimal(value.toString());
const strOrNull = (value: Prisma.Decimal | null) => (value === null ? null : value.toString());

/** Prisma passes `contains` to LIKE as is, so % and _ in a search would act as wildcards. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export type IngredientRow = {
  id: string;
  name: string;
  category: Category;
  baseUnit: BaseUnit;
  stockQty: string;
  avgUnitCost: string | null;
  value: string;
  lowStockThreshold: string;
  isLow: boolean;
  archived: boolean;
};

/** The inventory list: search by name, filter by category, archived hidden unless asked. */
export async function listIngredients(filters: IngredientFilters): Promise<IngredientRow[]> {
  const rows = await db.ingredient.findMany({
    where: {
      archivedAt: filters.archived ? undefined : null,
      category: filters.category,
      ...(filters.q && { name: { contains: escapeLike(filters.q), mode: "insensitive" } }),
    },
    orderBy: [{ nameKey: "asc" }],
    select: {
      id: true,
      name: true,
      category: true,
      baseUnit: true,
      stockQty: true,
      avgUnitCost: true,
      lowStockThreshold: true,
      archivedAt: true,
    },
  });
  return rows.map((row) => {
    const stock = {
      stockQty: dec(row.stockQty),
      avgUnitCost: row.avgUnitCost && dec(row.avgUnitCost),
    };
    return {
      id: row.id,
      name: row.name,
      category: row.category,
      baseUnit: row.baseUnit,
      stockQty: str(row.stockQty),
      avgUnitCost: strOrNull(row.avgUnitCost),
      value: toDbString(stockValue(stock), SCALE.money),
      lowStockThreshold: str(row.lowStockThreshold),
      isLow: isLowStock(stock.stockQty, dec(row.lowStockThreshold)),
      archived: row.archivedAt !== null,
    };
  });
}

export type PurchaseOptionView = {
  id: string;
  label: string;
  packSize: string;
  latestPrice: string | null;
  latestPriceAt: string | null;
  archived: boolean;
};

const optionSelect = {
  id: true,
  label: true,
  packSize: true,
  latestPrice: true,
  latestPriceAt: true,
  archivedAt: true,
} satisfies Prisma.PurchaseOptionSelect;

function toOptionView(option: Prisma.PurchaseOptionGetPayload<{ select: typeof optionSelect }>) {
  return {
    id: option.id,
    label: option.label,
    packSize: str(option.packSize),
    latestPrice: strOrNull(option.latestPrice),
    latestPriceAt: option.latestPriceAt?.toISOString() ?? null,
    archived: option.archivedAt !== null,
  } satisfies PurchaseOptionView;
}

export type IngredientDetail = IngredientRow & {
  gramsPerUnit: string;
  supplier: string | null;
  notes: string | null;
  options: PurchaseOptionView[];
  hasMovements: boolean;
  estimate: { unitCost: string | null; source: UnitCostSource };
};

export async function getIngredient(id: string): Promise<IngredientDetail | null> {
  const row = await db.ingredient.findUnique({
    where: { id },
    include: {
      purchaseOptions: { select: optionSelect, orderBy: [{ packSize: "asc" }, { label: "asc" }] },
      _count: { select: { movements: true } },
    },
  });
  if (!row) return null;
  const stock = {
    stockQty: dec(row.stockQty),
    avgUnitCost: row.avgUnitCost && dec(row.avgUnitCost),
  };
  const active = row.purchaseOptions.filter((option) => option.archivedAt === null);
  const estimate = estimateUnitCost({
    avgUnitCost: stock.avgUnitCost,
    options: active.map((option) => ({
      packSize: dec(option.packSize),
      latestPrice: option.latestPrice && dec(option.latestPrice),
    })),
  });
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    baseUnit: row.baseUnit,
    gramsPerUnit: str(row.gramsPerUnit),
    stockQty: str(row.stockQty),
    avgUnitCost: strOrNull(row.avgUnitCost),
    value: toDbString(stockValue(stock), SCALE.money),
    lowStockThreshold: str(row.lowStockThreshold),
    isLow: isLowStock(stock.stockQty, dec(row.lowStockThreshold)),
    archived: row.archivedAt !== null,
    supplier: row.supplier,
    notes: row.notes,
    // Active pack sizes first, each group smallest first.
    options: [...active, ...row.purchaseOptions.filter((option) => option.archivedAt !== null)].map(
      toOptionView,
    ),
    hasMovements: row._count.movements > 0,
    estimate: {
      unitCost: estimate.value && toDbString(estimate.value, SCALE.unitCost),
      source: estimate.source,
    },
  };
}

export type PurchaseOptionForEdit = PurchaseOptionView & {
  ingredientId: string;
  ingredientName: string;
  baseUnit: BaseUnit;
};

export async function getPurchaseOption(id: string): Promise<PurchaseOptionForEdit | null> {
  const option = await db.purchaseOption.findUnique({
    where: { id },
    select: { ...optionSelect, ingredient: { select: { id: true, name: true, baseUnit: true } } },
  });
  if (!option) return null;
  return {
    ...toOptionView(option),
    ingredientId: option.ingredient.id,
    ingredientName: option.ingredient.name,
    baseUnit: option.ingredient.baseUnit,
  };
}

export type PurchaseRow = {
  id: string;
  purchasedOn: string;
  packSize: string;
  packs: number;
  pricePerPack: string;
  totalCost: string;
  baseQty: string;
  priceChanged: boolean;
  optionLabel: string | null;
  supplier: string | null;
  createdByName: string;
  reversed: boolean;
};

const purchaseSelect = {
  id: true,
  purchasedOn: true,
  packSize: true,
  packs: true,
  pricePerPack: true,
  totalCost: true,
  baseQty: true,
  priceChanged: true,
  supplier: true,
  packLabel: true,
  createdBy: { select: { name: true } },
} satisfies Prisma.IngredientPurchaseSelect;

function toPurchaseRow(
  row: Prisma.IngredientPurchaseGetPayload<{ select: typeof purchaseSelect }>,
  reversed: ReadonlySet<string>,
): PurchaseRow {
  return {
    id: row.id,
    purchasedOn: dateToDay(row.purchasedOn),
    packSize: str(row.packSize),
    packs: row.packs,
    pricePerPack: str(row.pricePerPack),
    totalCost: str(row.totalCost),
    baseQty: str(row.baseQty),
    priceChanged: row.priceChanged,
    // The label as bought, not the option's current one (ARCH §4.3).
    optionLabel: row.packLabel || null,
    supplier: row.supplier,
    createdByName: row.createdBy.name,
    reversed: reversed.has(row.id),
  };
}

/** Purchase history (the price history, ARCH §4.3), newest first. */
export async function listPurchases(ingredientId: string, take = 50): Promise<PurchaseRow[]> {
  const rows = await db.ingredientPurchase.findMany({
    where: { ingredientId },
    orderBy: [{ purchasedOn: "desc" }, { createdAt: "desc" }],
    take,
    select: purchaseSelect,
  });
  const reversed = await reversedPurchaseIds(rows.map((row) => row.id));
  return rows.map((row) => toPurchaseRow(row, reversed));
}

async function reversedPurchaseIds(purchaseIds: string[]): Promise<Set<string>> {
  if (purchaseIds.length === 0) return new Set();
  const reversals = await db.stockMovement.findMany({
    where: { type: "REVERSAL", sourceType: "PURCHASE", sourceId: { in: purchaseIds } },
    select: { sourceId: true },
  });
  return new Set(reversals.flatMap((r) => (r.sourceId ? [r.sourceId] : [])));
}

export type PurchaseForReversal = PurchaseRow & {
  ingredientId: string;
  ingredientName: string;
  baseUnit: BaseUnit;
  stockQty: string;
};

export async function getPurchase(id: string): Promise<PurchaseForReversal | null> {
  const row = await db.ingredientPurchase.findUnique({
    where: { id },
    select: {
      ...purchaseSelect,
      ingredient: { select: { id: true, name: true, baseUnit: true, stockQty: true } },
    },
  });
  if (!row) return null;
  return {
    ...toPurchaseRow(row, await reversedPurchaseIds([row.id])),
    ingredientId: row.ingredient.id,
    ingredientName: row.ingredient.name,
    baseUnit: row.ingredient.baseUnit,
    stockQty: str(row.ingredient.stockQty),
  };
}

export type MovementRow = {
  id: string;
  type: MovementType;
  qtyDelta: string;
  unitCost: string;
  valueDelta: string;
  stockAfter: string;
  avgUnitCostAfter: string;
  reason: string | null;
  occurredAt: string;
  createdByName: string;
};

export const MOVEMENTS_PAGE_SIZE = 25;

/** One page of the stock ledger, newest first, with type and Colombo-date filters. */
export async function listMovements(
  ingredientId: string,
  filters: MovementFilters,
): Promise<{ rows: MovementRow[]; total: number; page: number; pageCount: number }> {
  const occurredAt: Prisma.DateTimeFilter = {};
  if (filters.from) occurredAt.gte = startOfBusinessDay(filters.from);
  if (filters.to) {
    const next = startOfBusinessDay(filters.to);
    next.setUTCDate(next.getUTCDate() + 1);
    occurredAt.lt = next;
  }
  const where: Prisma.StockMovementWhereInput = {
    ingredientId,
    type: filters.type,
    ...((filters.from || filters.to) && { occurredAt }),
  };
  const total = await db.stockMovement.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / MOVEMENTS_PAGE_SIZE));
  const page = Math.min(filters.page, pageCount);
  const rows = await db.stockMovement.findMany({
    where,
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * MOVEMENTS_PAGE_SIZE,
    take: MOVEMENTS_PAGE_SIZE,
    select: {
      id: true,
      type: true,
      qtyDelta: true,
      unitCost: true,
      valueDelta: true,
      stockAfter: true,
      avgUnitCostAfter: true,
      reason: true,
      occurredAt: true,
      createdBy: { select: { name: true } },
    },
  });
  return {
    rows: rows.map((row) => ({
      id: row.id,
      type: row.type,
      qtyDelta: str(row.qtyDelta),
      unitCost: str(row.unitCost),
      valueDelta: str(row.valueDelta),
      stockAfter: str(row.stockAfter),
      avgUnitCostAfter: str(row.avgUnitCostAfter),
      reason: row.reason,
      occurredAt: row.occurredAt.toISOString(),
      createdByName: row.createdBy.name,
    })),
    total,
    page,
    pageCount,
  };
}

export type PurchaseFormIngredient = {
  id: string;
  name: string;
  baseUnit: BaseUnit;
  stockQty: string;
  avgUnitCost: string | null;
  options: { id: string; label: string; packSize: string; latestPrice: string | null }[];
};

/** Active ingredients with their active pack sizes, for the purchase form and its preview. */
export async function listPurchaseFormIngredients(): Promise<PurchaseFormIngredient[]> {
  const rows = await db.ingredient.findMany({
    where: { archivedAt: null },
    orderBy: { nameKey: "asc" },
    select: {
      id: true,
      name: true,
      baseUnit: true,
      stockQty: true,
      avgUnitCost: true,
      purchaseOptions: {
        where: { archivedAt: null },
        orderBy: { packSize: "asc" },
        select: { id: true, label: true, packSize: true, latestPrice: true },
      },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    baseUnit: row.baseUnit,
    stockQty: str(row.stockQty),
    avgUnitCost: strOrNull(row.avgUnitCost),
    options: row.purchaseOptions.map((option) => ({
      id: option.id,
      label: option.label,
      packSize: str(option.packSize),
      latestPrice: strOrNull(option.latestPrice),
    })),
  }));
}

export type UnitCostEstimate = { value: Decimal | null; source: UnitCostSource };

/**
 * The estimate unit cost of each ingredient (§4.6), for recipe and calculator costs. Server
 * use only: the values are unrounded Decimals, so callers round once, at the end.
 */
export async function estimateUnitCosts(
  ingredientIds: readonly string[],
): Promise<Map<string, UnitCostEstimate>> {
  const rows = await db.ingredient.findMany({
    where: { id: { in: [...new Set(ingredientIds)] } },
    select: {
      id: true,
      avgUnitCost: true,
      purchaseOptions: {
        where: { archivedAt: null },
        select: { packSize: true, latestPrice: true },
      },
    },
  });
  return new Map(
    rows.map((row) => [
      row.id,
      estimateUnitCost({
        avgUnitCost: row.avgUnitCost && dec(row.avgUnitCost),
        options: row.purchaseOptions.map((option) => ({
          packSize: dec(option.packSize),
          latestPrice: option.latestPrice && dec(option.latestPrice),
        })),
      }),
    ]),
  );
}

export type RecipeFormIngredient = {
  id: string;
  name: string;
  baseUnit: BaseUnit;
  gramsPerUnit: string;
  unitCost: string | null;
  costSource: UnitCostSource;
};

/** Active ingredients for the recipe editor's picker and live cost panel. */
export async function listRecipeFormIngredients(): Promise<RecipeFormIngredient[]> {
  const rows = await db.ingredient.findMany({
    where: { archivedAt: null },
    orderBy: { nameKey: "asc" },
    select: { id: true, name: true, baseUnit: true, gramsPerUnit: true },
  });
  const costs = await estimateUnitCosts(rows.map((row) => row.id));
  return rows.map((row) => {
    const cost = costs.get(row.id);
    return {
      id: row.id,
      name: row.name,
      baseUnit: row.baseUnit,
      gramsPerUnit: str(row.gramsPerUnit),
      // Unrounded, so the live preview matches the server to the cent (rounded at display).
      unitCost: cost?.value ? cost.value.toFixed() : null,
      costSource: cost?.source ?? "NONE",
    };
  });
}

/** Stock on hand per ingredient, in the base unit, for stock warnings (§4.8). */
export async function stockLevels(ingredientIds: readonly string[]): Promise<Map<string, string>> {
  const rows = await db.ingredient.findMany({
    where: { id: { in: [...new Set(ingredientIds)] } },
    select: { id: true, stockQty: true },
  });
  return new Map(rows.map((row) => [row.id, str(row.stockQty)]));
}

/** Stock and current WAC per ingredient, for baking's confirm preview (M8). */
export async function stockAndCost(
  ingredientIds: readonly string[],
): Promise<Map<string, { stockQty: string; avgUnitCost: string | null }>> {
  const rows = await db.ingredient.findMany({
    where: { id: { in: [...new Set(ingredientIds)] } },
    select: { id: true, stockQty: true, avgUnitCost: true },
  });
  return new Map(
    rows.map((row) => [
      row.id,
      { stockQty: str(row.stockQty), avgUnitCost: row.avgUnitCost && str(row.avgUnitCost) },
    ]),
  );
}
