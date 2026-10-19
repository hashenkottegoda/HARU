import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { Decimal, SCALE, toDbString } from "@/lib/decimal";
import type { BaseUnit } from "@/lib/units";
import { estimateUnitCosts, type UnitCostEstimate } from "@/features/inventory/queries";
import type { UnitCostSource } from "@/features/inventory/stock.calc";
import {
  baseDough,
  costPerCookie,
  recipeCost,
  recipeCostSource,
  suggestedYield,
} from "./recipe.calc";

// Reads for the recipe pages. Costs are estimates at today's prices (§4.6, §4.7), recomputed on
// every read; every Decimal leaves here as a string (ARCH §3.2). Costs are never stored, so they
// leave unrounded and are rounded once, for display, like the editor's live preview.

const str = (value: Prisma.Decimal) => value.toString();
const dec = (value: Prisma.Decimal) => new Decimal(value.toString());
/** A computed value in full, in plain notation (no exponent), for rounding at display. */
const exact = (value: Decimal) => value.toFixed();

export type RecipeCost = {
  /** Σ priced lines only; `complete` is false when a line has no price. */
  recipeCost: string;
  costPerGram: string;
  costPerCookie: string;
  complete: boolean;
  source: UnitCostSource;
};

const versionSelect = {
  id: true,
  recipeId: true,
  versionNumber: true,
  standardCookieWeightG: true,
  expectedYield: true,
  estimatedDoughG: true,
  measuredDoughG: true,
  notes: true,
  archivedAt: true,
  createdAt: true,
  createdBy: { select: { name: true } },
  lines: {
    orderBy: { sortOrder: "asc" },
    select: {
      ingredientId: true,
      qty: true,
      note: true,
      ingredient: {
        select: { name: true, baseUnit: true, gramsPerUnit: true, archivedAt: true },
      },
    },
  },
} satisfies Prisma.RecipeVersionSelect;

type VersionRow = Prisma.RecipeVersionGetPayload<{ select: typeof versionSelect }>;

/** Today's estimate unit costs for the versions' ingredients, in one read for all of them. */
function loadCosts(versions: readonly VersionRow[]) {
  return estimateUnitCosts(
    versions.flatMap((version) => version.lines.map((line) => line.ingredientId)),
  );
}

/** Costs a version at the estimate unit costs from `loadCosts`. */
function costVersion(version: VersionRow, costs: Map<string, UnitCostEstimate>) {
  const lines = version.lines.map((line) => {
    const estimate = costs.get(line.ingredientId) ?? { value: null, source: "NONE" as const };
    const qty = dec(line.qty);
    return {
      ingredientId: line.ingredientId,
      name: line.ingredient.name,
      baseUnit: line.ingredient.baseUnit,
      gramsPerUnit: str(line.ingredient.gramsPerUnit),
      ingredientArchived: line.ingredient.archivedAt !== null,
      qty: str(line.qty),
      note: line.note,
      unitCost: estimate.value && exact(estimate.value),
      lineCost: estimate.value && exact(qty.times(estimate.value)),
      costSource: estimate.source,
      // For the totals below.
      priced: { qty, unitCost: estimate.value },
    };
  });
  const total = recipeCost(lines.map((line) => line.priced));
  const baseDoughG = baseDough({
    estimatedDoughG: dec(version.estimatedDoughG),
    measuredDoughG: version.measuredDoughG && dec(version.measuredDoughG),
  });
  const standardCookieWeightG = dec(version.standardCookieWeightG);
  const perCookie = costPerCookie({
    recipeCost: total.total,
    baseDoughG,
    standardCookieWeightG,
  });
  const cost: RecipeCost = {
    recipeCost: exact(total.total),
    costPerGram: exact(perCookie.perGram),
    costPerCookie: exact(perCookie.perCookie),
    complete: total.complete,
    source: recipeCostSource(lines.map((line) => line.costSource)),
  };
  return {
    lines: lines.map(({ priced: _priced, ...line }) => line),
    baseDoughG,
    standardCookieWeightG,
    cost,
  };
}

export type RecipeLineView = {
  ingredientId: string;
  name: string;
  baseUnit: BaseUnit;
  gramsPerUnit: string;
  /** Shown in old versions; can't be added to new ones. */
  ingredientArchived: boolean;
  qty: string;
  note: string | null;
  unitCost: string | null;
  lineCost: string | null;
  costSource: UnitCostSource;
};

export type RecipeVersionView = {
  id: string;
  recipeId: string;
  recipeName: string;
  versionNumber: number;
  isCurrent: boolean;
  archived: boolean;
  standardCookieWeightG: string;
  expectedYield: number;
  estimatedDoughG: string;
  measuredDoughG: string | null;
  baseDoughG: string;
  /** "Using estimated weight" when false (§4.7). */
  usesMeasuredDough: boolean;
  suggestedYield: number;
  notes: string | null;
  createdAt: string;
  createdByName: string;
  lines: RecipeLineView[];
  cost: RecipeCost;
};

const viewSelect = {
  ...versionSelect,
  recipe: { select: { name: true, currentVersionId: true, archivedAt: true } },
} satisfies Prisma.RecipeVersionSelect;

function toView(
  row: Prisma.RecipeVersionGetPayload<{ select: typeof viewSelect }>,
  costs: Map<string, UnitCostEstimate>,
): RecipeVersionView {
  const costed = costVersion(row, costs);
  return {
    id: row.id,
    recipeId: row.recipeId,
    recipeName: row.recipe.name,
    versionNumber: row.versionNumber,
    isCurrent: row.recipe.currentVersionId === row.id,
    archived: row.archivedAt !== null,
    standardCookieWeightG: str(row.standardCookieWeightG),
    expectedYield: row.expectedYield,
    estimatedDoughG: str(row.estimatedDoughG),
    measuredDoughG: row.measuredDoughG && str(row.measuredDoughG),
    baseDoughG: toDbString(costed.baseDoughG, SCALE.qty),
    usesMeasuredDough: row.measuredDoughG !== null,
    suggestedYield: suggestedYield(costed),
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    createdByName: row.createdBy.name,
    lines: costed.lines,
    cost: costed.cost,
  };
}

/** One version, read-only, with its lines and its cost at today's prices. */
export async function getRecipeVersion(versionId: string): Promise<RecipeVersionView | null> {
  const row = await db.recipeVersion.findUnique({ where: { id: versionId }, select: viewSelect });
  if (!row) return null;
  return toView(row, await loadCosts([row]));
}

/**
 * Every version that can be picked for a new baking item (not archived, of a cookie type that
 * isn't archived), plus `keepIds` (versions a draft already uses, whatever their state), with
 * today's costs. Two queries however many versions there are.
 */
export async function listPickableVersions(
  keepIds: readonly string[] = [],
): Promise<(RecipeVersionView & { recipeArchived: boolean })[]> {
  const rows = await db.recipeVersion.findMany({
    where: {
      OR: [
        { archivedAt: null, recipe: { archivedAt: null, currentVersionId: { not: null } } },
        { id: { in: [...keepIds] } },
      ],
    },
    select: viewSelect,
  });
  const costs = await loadCosts(rows);
  return rows.map((row) => ({
    ...toView(row, costs),
    recipeArchived: row.recipe.archivedAt !== null,
  }));
}

export type CookieTypeRow = {
  id: string;
  name: string;
  archived: boolean;
  /** The stored image's file name (it changes with every upload), or null. */
  image: string | null;
  currentVersion: { id: string; versionNumber: number; cost: RecipeCost } | null;
};

/** The cookie type list with each current version's cost per cookie. Archived hidden unless asked. */
export async function listCookieTypes(
  filters: { archived?: boolean } = {},
): Promise<CookieTypeRow[]> {
  const rows = await db.recipe.findMany({
    where: { archivedAt: filters.archived ? undefined : null },
    orderBy: { nameKey: "asc" },
    select: {
      id: true,
      name: true,
      archivedAt: true,
      imagePath: true,
      currentVersion: { select: versionSelect },
    },
  });
  const current = rows.flatMap((row) => (row.currentVersion ? [row.currentVersion] : []));
  const costs = await loadCosts(current);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    archived: row.archivedAt !== null,
    image: row.imagePath,
    currentVersion: row.currentVersion && {
      id: row.currentVersion.id,
      versionNumber: row.currentVersion.versionNumber,
      cost: costVersion(row.currentVersion, costs).cost,
    },
  }));
}

export type CookieTypeDetail = {
  id: string;
  name: string;
  description: string | null;
  archived: boolean;
  image: string | null;
  currentVersionId: string | null;
  /** Newest first, for the version history (no costs: open a version to see them). */
  versions: {
    id: string;
    versionNumber: number;
    archived: boolean;
    createdAt: string;
    createdByName: string;
  }[];
};

export async function getCookieType(id: string): Promise<CookieTypeDetail | null> {
  const row = await db.recipe.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      description: true,
      archivedAt: true,
      imagePath: true,
      currentVersionId: true,
      versions: {
        orderBy: { versionNumber: "desc" },
        select: {
          id: true,
          versionNumber: true,
          archivedAt: true,
          createdAt: true,
          createdBy: { select: { name: true } },
        },
      },
    },
  });
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    archived: row.archivedAt !== null,
    image: row.imagePath,
    currentVersionId: row.currentVersionId,
    versions: row.versions.map((version) => ({
      id: version.id,
      versionNumber: version.versionNumber,
      archived: version.archivedAt !== null,
      createdAt: version.createdAt.toISOString(),
      createdByName: version.createdBy.name,
    })),
  };
}

/** The stored image name of a cookie type, for the image route. */
export async function getCookieTypeImageName(id: string): Promise<string | null> {
  const row = await db.recipe.findUnique({ where: { id }, select: { imagePath: true } });
  return row?.imagePath ?? null;
}

export type VersionCostRow = {
  recipeId: string;
  recipeName: string;
  recipeArchived: boolean;
  versionId: string;
  versionNumber: number;
  isCurrent: boolean;
  archived: boolean;
  createdAt: string;
  baseDoughG: string;
  standardCookieWeightG: string;
  cost: RecipeCost;
};

/** Every version's cost at today's prices (report 1), optionally only versions created in a range. */
export async function listVersionCosts(
  created: { gte?: Date; lt?: Date } = {},
): Promise<VersionCostRow[]> {
  const rows = await db.recipeVersion.findMany({
    where: { createdAt: created },
    orderBy: [{ recipe: { nameKey: "asc" } }, { versionNumber: "desc" }],
    select: {
      ...versionSelect,
      recipe: { select: { name: true, archivedAt: true, currentVersionId: true } },
    },
  });
  const costs = await loadCosts(rows);
  return rows.map((row) => {
    const costed = costVersion(row, costs);
    return {
      recipeId: row.recipeId,
      recipeName: row.recipe.name,
      recipeArchived: row.recipe.archivedAt !== null,
      versionId: row.id,
      versionNumber: row.versionNumber,
      isCurrent: row.recipe.currentVersionId === row.id,
      archived: row.archivedAt !== null,
      createdAt: row.createdAt.toISOString(),
      baseDoughG: toDbString(costed.baseDoughG, SCALE.qty),
      standardCookieWeightG: str(row.standardCookieWeightG),
      cost: costed.cost,
    };
  });
}
