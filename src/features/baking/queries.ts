import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { stockAndCost, stockLevels } from "@/features/inventory/queries";
import { getCookieType, getRecipeVersion, listCookieTypes } from "@/features/recipes/queries";
import { getOvenRate } from "@/features/settings/queries";
import { dateToDay, dayToDate } from "@/lib/dates";
import { Decimal } from "@/lib/decimal";
import type { BakingStatus, SessionFilters } from "./schemas";
import { consumptionForItem, ovenCost } from "./session.calc";

// Reads for baking sessions (M7). Costs come from the stored ESTIMATED snapshots, the numbers as
// of the last draft save (§4.10), and are summed here, unrounded; the UI rounds for display.
// Confirmed sessions (M8) show their actual costs instead.

const LIST_LIMIT = 200;

type SnapshotRow = {
  kind: "ESTIMATED" | "ACTUAL";
  component: string;
  amount: Prisma.Decimal;
  meta: unknown;
};

const snapshotSelect = { kind: true, component: true, amount: true, meta: true } as const;

/** The ESTIMATED components: ingredients, oven, and whether every ingredient had a price. */
function estimated(snapshots: readonly SnapshotRow[]) {
  const pick = (component: string) =>
    snapshots.find((s) => s.kind === "ESTIMATED" && s.component === component);
  const ingredient = pick("INGREDIENT");
  const oven = pick("OVEN");
  const ingredientCost = new Decimal(ingredient?.amount.toString() ?? "0");
  const ovenCost = new Decimal(oven?.amount.toString() ?? "0");
  const meta = ingredient?.meta as { complete?: unknown } | null | undefined;
  return {
    ingredientCost,
    ovenCost,
    totalCost: ingredientCost.plus(ovenCost),
    complete: meta?.complete !== false,
  };
}

const perCookie = (total: Decimal, cookies: number) =>
  cookies === 0 ? null : total.div(cookies).toFixed();

export type SessionRow = {
  id: string;
  bakedOn: string;
  status: BakingStatus;
  /** "Name v1" per item, in order. */
  cookieTypes: string[];
  cookiesProduced: number;
  ovenMinutes: number;
  /** Actual once confirmed, else the estimate. */
  totalCost: string;
  costPerCookie: string | null;
  costIsEstimate: boolean;
  complete: boolean;
};

/** Newest baking day first, filtered by status and a day range (inclusive). */
export async function listSessions(
  filters: SessionFilters = {},
  { take = LIST_LIMIT }: { take?: number } = {},
): Promise<SessionRow[]> {
  const bakedOn: Prisma.DateTimeFilter = {};
  if (filters.from) bakedOn.gte = dayToDate(filters.from);
  if (filters.to) bakedOn.lte = dayToDate(filters.to);
  const rows = await db.bakingSession.findMany({
    where: {
      ...(filters.status && { status: filters.status }),
      ...((filters.from || filters.to) && { bakedOn }),
    },
    orderBy: [{ bakedOn: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take,
    select: {
      id: true,
      bakedOn: true,
      status: true,
      ovenMinutes: true,
      totalCost: true,
      costPerCookie: true,
      costSnapshots: { select: snapshotSelect },
      items: {
        orderBy: { sortOrder: "asc" },
        select: {
          cookiesProduced: true,
          recipeVersion: { select: { versionNumber: true, recipe: { select: { name: true } } } },
        },
      },
    },
  });
  return rows.map((row) => {
    const cookies = row.items.reduce((sum, item) => sum + item.cookiesProduced, 0);
    const estimate = estimated(row.costSnapshots);
    const actual = row.totalCost && row.costPerCookie;
    return {
      id: row.id,
      bakedOn: dateToDay(row.bakedOn),
      status: row.status,
      cookieTypes: row.items.map(
        (item) => `${item.recipeVersion.recipe.name} v${item.recipeVersion.versionNumber}`,
      ),
      cookiesProduced: cookies,
      ovenMinutes: row.ovenMinutes,
      totalCost: row.totalCost?.toString() ?? estimate.totalCost.toFixed(),
      costPerCookie: actual
        ? (row.costPerCookie?.toString() ?? null)
        : perCookie(estimate.totalCost, cookies),
      costIsEstimate: !actual,
      complete: actual ? true : estimate.complete,
    };
  });
}

/** The actual costs set at confirmation (M8), unrounded strings as stored. */
export type ActualCosts = {
  ingredientCost: string;
  ovenCost: string;
  totalCost: string;
  costPerCookie: string;
  /** Informational; null when every cookie was wasted (D-03). */
  costPerSaleable: string | null;
};

export type SessionItemDetail = {
  id: string;
  recipeId: string;
  recipeName: string;
  recipeVersionId: string;
  versionNumber: number;
  cookieWeightG: string;
  cookiesProduced: number;
  wasteCount: number;
  saleableCount: number;
  doughG: string;
  factor: string;
  /** The ESTIMATED snapshot as of the last draft save. */
  ingredientCost: string;
  ovenCost: string;
  totalCost: string;
  costPerCookie: string;
  costPerSaleable: string | null;
  complete: boolean;
  /** Set once confirmed. */
  actual: ActualCosts | null;
};

export type ConsumptionRow = {
  id: string;
  itemLabel: string;
  ingredientId: string;
  ingredientName: string;
  baseUnit: "G" | "ML" | "PIECE";
  scaledQty: string;
  deductedQty: string;
  unitCost: string;
  cost: string;
};

export type SessionDetail = {
  id: string;
  bakedOn: string;
  status: BakingStatus;
  /** Sent back with each draft save and with confirmation (optimistic locking). */
  lockVersion: number;
  ovenMinutes: number;
  ovenRateSnapshot: string;
  ovenTemperatureC: number | null;
  preheatMinutes: number | null;
  notes: string | null;
  createdAt: string;
  createdByName: string;
  updatedAt: string;
  cancelledAt: string | null;
  cancelledByName: string | null;
  confirmedAt: string | null;
  confirmedByName: string | null;
  reversedAt: string | null;
  reversedByName: string | null;
  reversalReason: string | null;
  /** The draft that re-records this reversed session, and the session this one corrects. */
  correctedBySessionId: string | null;
  correctsSessionId: string | null;
  items: SessionItemDetail[];
  /** Estimated totals (ESTIMATED snapshots). */
  totals: {
    doughG: string;
    cookiesProduced: number;
    saleableCount: number;
    ingredientCost: string;
    ovenCost: string;
    totalCost: string;
    costPerCookie: string | null;
    costPerSaleable: string | null;
    complete: boolean;
  };
  actual: ActualCosts | null;
  consumption: ConsumptionRow[];
};

const strOrNull = (value: Prisma.Decimal | null) => (value === null ? null : value.toString());

export async function getSession(id: string): Promise<SessionDetail | null> {
  const row = await db.bakingSession.findUnique({
    where: { id },
    select: {
      id: true,
      bakedOn: true,
      status: true,
      lockVersion: true,
      ovenMinutes: true,
      ovenRateSnapshot: true,
      ovenTemperatureC: true,
      preheatMinutes: true,
      notes: true,
      createdAt: true,
      updatedAt: true,
      cancelledAt: true,
      confirmedAt: true,
      reversedAt: true,
      reversalReason: true,
      correctedBySessionId: true,
      corrects: { select: { id: true } },
      ovenCost: true,
      ingredientCost: true,
      totalCost: true,
      costPerCookie: true,
      createdBy: { select: { name: true } },
      cancelledBy: { select: { name: true } },
      confirmedBy: { select: { name: true } },
      reversedBy: { select: { name: true } },
      costSnapshots: { select: snapshotSelect },
      items: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          recipeVersionId: true,
          cookieWeightG: true,
          cookiesProduced: true,
          wasteCount: true,
          doughG: true,
          factor: true,
          ingredientCost: true,
          ovenCost: true,
          totalCost: true,
          costPerCookie: true,
          costPerSaleable: true,
          costSnapshots: { select: snapshotSelect },
          recipeVersion: {
            select: { versionNumber: true, recipe: { select: { id: true, name: true } } },
          },
          consumption: {
            orderBy: { ingredient: { nameKey: "asc" } },
            select: {
              id: true,
              ingredientId: true,
              scaledQty: true,
              deductedQty: true,
              unitCost: true,
              cost: true,
              ingredient: { select: { name: true, baseUnit: true } },
            },
          },
        },
      },
    },
  });
  if (!row) return null;
  const items = row.items.map((item): SessionItemDetail => {
    const estimate = estimated(item.costSnapshots);
    const saleable = item.cookiesProduced - item.wasteCount;
    return {
      id: item.id,
      recipeId: item.recipeVersion.recipe.id,
      recipeName: item.recipeVersion.recipe.name,
      recipeVersionId: item.recipeVersionId,
      versionNumber: item.recipeVersion.versionNumber,
      cookieWeightG: item.cookieWeightG.toString(),
      cookiesProduced: item.cookiesProduced,
      wasteCount: item.wasteCount,
      saleableCount: saleable,
      doughG: item.doughG.toString(),
      factor: item.factor.toString(),
      ingredientCost: estimate.ingredientCost.toFixed(),
      ovenCost: estimate.ovenCost.toFixed(),
      totalCost: estimate.totalCost.toFixed(),
      costPerCookie: estimate.totalCost.div(item.cookiesProduced).toFixed(),
      costPerSaleable: perCookie(estimate.totalCost, saleable),
      complete: estimate.complete,
      actual:
        item.ingredientCost && item.ovenCost && item.totalCost && item.costPerCookie
          ? {
              ingredientCost: item.ingredientCost.toString(),
              ovenCost: item.ovenCost.toString(),
              totalCost: item.totalCost.toString(),
              costPerCookie: item.costPerCookie.toString(),
              costPerSaleable: strOrNull(item.costPerSaleable),
            }
          : null,
    };
  });
  const estimate = estimated(row.costSnapshots);
  const cookies = items.reduce((sum, item) => sum + item.cookiesProduced, 0);
  const saleable = items.reduce((sum, item) => sum + item.saleableCount, 0);
  return {
    id: row.id,
    bakedOn: dateToDay(row.bakedOn),
    status: row.status,
    lockVersion: row.lockVersion,
    ovenMinutes: row.ovenMinutes,
    ovenRateSnapshot: row.ovenRateSnapshot.toString(),
    ovenTemperatureC: row.ovenTemperatureC,
    preheatMinutes: row.preheatMinutes,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    createdByName: row.createdBy.name,
    updatedAt: row.updatedAt.toISOString(),
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelledByName: row.cancelledBy?.name ?? null,
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    confirmedByName: row.confirmedBy?.name ?? null,
    reversedAt: row.reversedAt?.toISOString() ?? null,
    reversedByName: row.reversedBy?.name ?? null,
    reversalReason: row.reversalReason,
    correctedBySessionId: row.correctedBySessionId,
    correctsSessionId: row.corrects?.id ?? null,
    items,
    totals: {
      doughG: items.reduce((sum, item) => sum.plus(item.doughG), new Decimal(0)).toFixed(),
      cookiesProduced: cookies,
      saleableCount: saleable,
      ingredientCost: estimate.ingredientCost.toFixed(),
      ovenCost: estimate.ovenCost.toFixed(),
      totalCost: estimate.totalCost.toFixed(),
      costPerCookie: perCookie(estimate.totalCost, cookies),
      costPerSaleable: perCookie(estimate.totalCost, saleable),
      complete: estimate.complete,
    },
    actual:
      row.ingredientCost && row.ovenCost && row.totalCost && row.costPerCookie
        ? {
            ingredientCost: row.ingredientCost.toString(),
            ovenCost: row.ovenCost.toString(),
            totalCost: row.totalCost.toString(),
            costPerCookie: row.costPerCookie.toString(),
            costPerSaleable: perCookie(new Decimal(row.totalCost.toString()), saleable),
          }
        : null,
    consumption: row.items.flatMap((item) =>
      item.consumption.map((line) => ({
        id: line.id,
        itemLabel: `${item.recipeVersion.recipe.name} · v${item.recipeVersion.versionNumber}`,
        ingredientId: line.ingredientId,
        ingredientName: line.ingredient.name,
        baseUnit: line.ingredient.baseUnit,
        scaledQty: line.scaledQty.toString(),
        deductedQty: line.deductedQty.toString(),
        unitCost: line.unitCost.toString(),
        cost: line.cost.toString(),
      })),
    ),
  };
}

// ---------------------------------------------------------------------------
// The confirm preview (M8)
// ---------------------------------------------------------------------------

export type ConfirmPreview = {
  /** What confirming would take, per ingredient across items (pieces whole, D-01). */
  deductions: {
    ingredientId: string;
    name: string;
    baseUnit: "G" | "ML" | "PIECE";
    qty: string;
    stockQty: string;
    /** Null when the ingredient has no cost yet: it can't be deducted (§4.4). */
    avgUnitCost: string | null;
    short: boolean;
  }[];
  /** Cost at today's WAC; confirming stores the same once it deducts. */
  ingredientCost: string;
  ovenCost: string;
  totalCost: string;
  costPerCookie: string;
};

/** The deductions and actual costs a draft would get if it were confirmed now. Reads only. */
export async function getConfirmPreview(session: SessionDetail): Promise<ConfirmPreview> {
  const required = new Map<string, Decimal>();
  const names = new Map<string, { name: string; unit: "G" | "ML" | "PIECE" }>();
  for (const item of session.items) {
    const version = await getRecipeVersion(item.recipeVersionId);
    if (!version) continue;
    for (const line of version.lines) {
      names.set(line.ingredientId, { name: line.name, unit: line.baseUnit });
    }
    const { lines } = consumptionForItem({
      lines: version.lines.map((line) => ({
        ingredientId: line.ingredientId,
        unit: line.baseUnit,
        qty: new Decimal(line.qty),
        unitCost: null,
      })),
      baseDoughG: new Decimal(version.baseDoughG),
      cookiesProduced: item.cookiesProduced,
      cookieWeightG: new Decimal(item.cookieWeightG),
    });
    for (const line of lines) {
      const qty = line.deductedQty.toDecimalPlaces(4);
      required.set(
        line.ingredientId,
        (required.get(line.ingredientId) ?? new Decimal(0)).plus(qty),
      );
    }
  }
  const stock = await stockAndCost([...required.keys()]);
  let ingredientCost = new Decimal(0);
  const deductions = [...required.entries()].map(([ingredientId, qty]) => {
    const level = stock.get(ingredientId);
    const avgUnitCost = level?.avgUnitCost ?? null;
    if (avgUnitCost) ingredientCost = ingredientCost.plus(qty.times(avgUnitCost));
    const info = names.get(ingredientId);
    return {
      ingredientId,
      name: info?.name ?? "",
      baseUnit: info?.unit ?? "G",
      qty: qty.toFixed(),
      stockQty: level?.stockQty ?? "0",
      avgUnitCost,
      short: avgUnitCost === null || qty.gt(level?.stockQty ?? "0"),
    };
  });
  deductions.sort((a, b) => a.name.localeCompare(b.name, "en"));
  const oven = ovenCost({
    ovenMinutes: session.ovenMinutes,
    ovenRate: new Decimal(session.ovenRateSnapshot),
  });
  const total = ingredientCost.plus(oven);
  return {
    deductions,
    ingredientCost: ingredientCost.toFixed(),
    ovenCost: oven.toFixed(),
    totalCost: total.toFixed(),
    costPerCookie: total.div(session.totals.cookiesProduced).toFixed(),
  };
}

// ---------------------------------------------------------------------------
// The draft editor (T7.4)
// ---------------------------------------------------------------------------

/** A recipe version the editor can scale live, with today's estimate unit costs and stock. */
export type EditorVersion = {
  id: string;
  recipeId: string;
  recipeName: string;
  versionNumber: number;
  isCurrent: boolean;
  /** Archived versions (or types) appear only when the draft already uses them. */
  archived: boolean;
  baseDoughG: string;
  standardCookieWeightG: string;
  expectedYield: number;
  lines: {
    ingredientId: string;
    name: string;
    baseUnit: "G" | "ML" | "PIECE";
    qty: string;
    unitCost: string | null;
  }[];
};

export type SessionEditorData = {
  /** Cookie type name order, newest version first within a type. */
  versions: EditorVersion[];
  /** Base-unit stock per ingredient the versions use, for the "short by" warnings. */
  stock: Record<string, string>;
  /** The draft's own snapshot, or today's setting for a new draft (§4.9). */
  ovenRate: string;
};

/**
 * Everything the editor needs: every unarchived version of every unarchived cookie type, plus
 * the versions an existing draft already uses (`keepVersionIds`), each at today's estimate costs.
 */
export async function getSessionEditorData(
  options: { ovenRate?: string; keepVersionIds?: readonly string[] } = {},
): Promise<SessionEditorData> {
  const types = (await listCookieTypes()).filter((type) => type.currentVersion);
  const ids: string[] = [];
  for (const type of types) {
    const detail = await getCookieType(type.id);
    for (const version of detail?.versions ?? []) if (!version.archived) ids.push(version.id);
  }
  for (const id of options.keepVersionIds ?? []) if (!ids.includes(id)) ids.push(id);
  const versions: EditorVersion[] = [];
  for (const id of ids) {
    const version = await getRecipeVersion(id);
    if (!version) continue;
    const typeArchived = !types.some((type) => type.id === version.recipeId);
    versions.push({
      id: version.id,
      recipeId: version.recipeId,
      recipeName: version.recipeName,
      versionNumber: version.versionNumber,
      isCurrent: version.isCurrent,
      archived: version.archived || typeArchived,
      baseDoughG: version.baseDoughG,
      standardCookieWeightG: version.standardCookieWeightG,
      expectedYield: version.expectedYield,
      lines: version.lines.map((line) => ({
        ingredientId: line.ingredientId,
        name: line.name,
        baseUnit: line.baseUnit,
        qty: line.qty,
        unitCost: line.unitCost,
      })),
    });
  }
  versions.sort(
    (a, b) => a.recipeName.localeCompare(b.recipeName, "en") || b.versionNumber - a.versionNumber,
  );
  const stock = await stockLevels(versions.flatMap((v) => v.lines.map((l) => l.ingredientId)));
  return {
    versions,
    stock: Object.fromEntries(stock),
    ovenRate: options.ovenRate ?? (await getOvenRate()),
  };
}
