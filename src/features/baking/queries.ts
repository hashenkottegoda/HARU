import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { stockLevels } from "@/features/inventory/queries";
import { getCookieType, getRecipeVersion, listCookieTypes } from "@/features/recipes/queries";
import { getOvenRate } from "@/features/settings/queries";
import { dateToDay, dayToDate } from "@/lib/dates";
import { Decimal } from "@/lib/decimal";
import type { BakingStatus, SessionFilters } from "./schemas";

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
export async function listSessions(filters: SessionFilters = {}): Promise<SessionRow[]> {
  const bakedOn: Prisma.DateTimeFilter = {};
  if (filters.from) bakedOn.gte = dayToDate(filters.from);
  if (filters.to) bakedOn.lte = dayToDate(filters.to);
  const rows = await db.bakingSession.findMany({
    where: {
      ...(filters.status && { status: filters.status }),
      ...((filters.from || filters.to) && { bakedOn }),
    },
    orderBy: [{ bakedOn: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take: LIST_LIMIT,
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
  ingredientCost: string;
  ovenCost: string;
  totalCost: string;
  costPerCookie: string;
  /** Informational; null when every cookie was wasted (D-03). */
  costPerSaleable: string | null;
  complete: boolean;
};

export type SessionDetail = {
  id: string;
  bakedOn: string;
  status: BakingStatus;
  /** Sent back with each draft save (optimistic locking). */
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
  items: SessionItemDetail[];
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
};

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
      createdBy: { select: { name: true } },
      cancelledBy: { select: { name: true } },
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
          costSnapshots: { select: snapshotSelect },
          recipeVersion: {
            select: { versionNumber: true, recipe: { select: { id: true, name: true } } },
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
