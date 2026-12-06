import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCookieType, getRecipeVersion, listCookieTypes } from "@/features/recipes/queries";
import { stockLevels } from "@/features/inventory/queries";
import { getOvenRate } from "@/features/settings/queries";
import { Decimal } from "@haru/domain/decimal";
import { estimatedTotal, scaleRecipe } from "./scale.calc";
import { calculatorInputSchema, expectedOvenMinutesField, type CalculatorParams } from "./schemas";

// Reads for the calculator. It never writes: no stock movements, ever (M6). Everything leaves as
// strings (ARCH §3.2); the client scales with the shared calc and the server recomputes on save.

export type CalculatorRecipe = {
  recipeId: string;
  recipeName: string;
  versionId: string;
  versionNumber: number;
  isCurrent: boolean;
  baseDoughG: string;
  standardCookieWeightG: string;
  expectedYield: number;
  lines: {
    ingredientId: string;
    name: string;
    baseUnit: "G" | "ML" | "PIECE";
    qty: string;
    unitCost: string | null;
    costSource: "WAC" | "LATEST_PRICE" | "NONE";
    stockQty: string;
  }[];
};

export type CalculatorData = {
  cookieTypes: { id: string; name: string }[];
  /** Versions of the chosen type that pickers show: unarchived, newest first. */
  versions: { id: string; versionNumber: number; isCurrent: boolean }[];
  recipe: CalculatorRecipe | null;
  /** Rs per hour, for the optional expected oven time (§4.10). */
  ovenRate: string;
};

/**
 * The calculator's choices and the chosen recipe version. An unknown type or a version that is
 * archived or belongs to another type falls back to the type's current version.
 */
export async function getCalculatorData(
  params: Pick<CalculatorParams, "type" | "version">,
): Promise<CalculatorData> {
  const [allTypes, ovenRate] = await Promise.all([listCookieTypes(), getOvenRate()]);
  const types = allTypes.filter((row) => row.currentVersion);
  const cookieTypes = types.map((row) => ({ id: row.id, name: row.name }));
  const chosen = params.type ? await getCookieType(params.type) : null;
  if (!chosen || chosen.archived || !chosen.currentVersionId) {
    return { cookieTypes, versions: [], recipe: null, ovenRate };
  }
  const versions = chosen.versions
    .filter((version) => !version.archived)
    .map((version) => ({
      id: version.id,
      versionNumber: version.versionNumber,
      isCurrent: version.id === chosen.currentVersionId,
    }));
  const versionId = versions.some((version) => version.id === params.version)
    ? (params.version as string)
    : chosen.currentVersionId;
  const version = await getRecipeVersion(versionId);
  if (!version) return { cookieTypes, versions, recipe: null, ovenRate };
  const stock = await stockLevels(version.lines.map((line) => line.ingredientId));
  return {
    cookieTypes,
    versions,
    ovenRate,
    recipe: {
      recipeId: chosen.id,
      recipeName: chosen.name,
      versionId: version.id,
      versionNumber: version.versionNumber,
      isCurrent: version.isCurrent,
      baseDoughG: version.baseDoughG,
      standardCookieWeightG: version.standardCookieWeightG,
      expectedYield: version.expectedYield,
      lines: version.lines.map((line) => ({
        ingredientId: line.ingredientId,
        name: line.name,
        baseUnit: line.baseUnit,
        qty: line.qty,
        unitCost: line.unitCost,
        costSource: line.costSource,
        stockQty: stock.get(line.ingredientId) ?? "0",
      })),
    },
  };
}

// ---------------------------------------------------------------------------
// Saved calculations (T6.4): shown exactly as saved, never recomputed (D-40)
// ---------------------------------------------------------------------------

const decimalString = z.string().regex(/^-?\d+(\.\d+)?$/);
/** The stored line snapshot (calculator/service.ts). Parsed, so a bad row fails loudly. */
const snapshotLinesSchema = z.array(
  z.object({
    ingredientId: z.string(),
    name: z.string(),
    unit: z.enum(["G", "ML", "PIECE"]),
    recipeQty: decimalString,
    displayQty: decimalString,
    costQty: decimalString,
    unitCost: decimalString.nullable(),
    costSource: z.enum(["WAC", "LATEST_PRICE", "NONE"]),
    lineCost: decimalString.nullable(),
  }),
);
export type SavedCalculationLine = z.output<typeof snapshotLinesSchema>[number];

export type SavedCalculationRow = {
  id: string;
  name: string | null;
  recipeName: string;
  versionNumber: number;
  cookies: number;
  cookieWeightG: string;
  costPerCookie: string;
  /** False when a line had no price when it was saved. */
  complete: boolean;
  archived: boolean;
  createdAt: string;
};

/** The OVEN snapshot's meta (calculator/service.ts): the minutes and the rate it was costed at. */
const ovenMetaSchema = z.object({ minutes: z.number().int().min(0), ovenRate: decimalString });

/**
 * A saved calculation's money for display, from its exact snapshot: Σ the exact line costs, plus
 * the oven at the minutes and rate it was saved with. The 4 dp columns are rounded already, and
 * rounding them again for display could be a cent off the preview (M6 QA D3); this is rounded
 * once, at display, like the preview (D-39).
 */
function savedCosts(
  lines: readonly SavedCalculationLine[],
  cookies: number,
  ovenMeta: unknown,
): { ingredientCost: string; ovenCost: string | null; costPerCookie: string } {
  const ingredientCost = lines.reduce(
    (sum, line) => (line.lineCost === null ? sum : sum.plus(line.lineCost)),
    new Decimal(0),
  );
  const oven = ovenMeta === undefined ? null : ovenMetaSchema.parse(ovenMeta);
  const total = estimatedTotal({
    ingredientCost,
    cookies,
    ovenMinutes: oven?.minutes ?? null,
    ovenRate: new Decimal(oven?.ovenRate ?? 0),
  });
  return {
    ingredientCost: ingredientCost.toFixed(),
    ovenCost: total.ovenCost && total.ovenCost.toFixed(),
    costPerCookie: total.costPerCookie.toFixed(),
  };
}

const rowSelect = {
  id: true,
  name: true,
  cookies: true,
  cookieWeightG: true,
  lines: true,
  costSnapshots: {
    where: { kind: "ESTIMATED", component: "OVEN" },
    select: { meta: true },
  },
  archivedAt: true,
  createdAt: true,
  recipeVersion: { select: { versionNumber: true, recipe: { select: { name: true } } } },
} as const;

/** Saved calculations, newest first. Archived hidden unless asked. */
export async function listCalculations(
  filters: { archived?: boolean } = {},
): Promise<SavedCalculationRow[]> {
  const rows = await db.recipeCalculation.findMany({
    where: { archivedAt: filters.archived ? undefined : null },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
    select: rowSelect,
  });
  return rows.map((row) => {
    const lines = snapshotLinesSchema.parse(row.lines);
    return {
      id: row.id,
      name: row.name,
      recipeName: row.recipeVersion.recipe.name,
      versionNumber: row.recipeVersion.versionNumber,
      cookies: row.cookies,
      cookieWeightG: row.cookieWeightG.toString(),
      costPerCookie: savedCosts(lines, row.cookies, row.costSnapshots[0]?.meta).costPerCookie,
      complete: lines.every((line) => line.lineCost !== null),
      archived: row.archivedAt !== null,
      createdAt: row.createdAt.toISOString(),
    };
  });
}

export type SavedCalculationDetail = SavedCalculationRow & {
  recipeId: string;
  recipeVersionId: string;
  /** The version is archived: recalculating falls back to the current version. */
  versionArchived: boolean;
  /** The cookie type is archived: it can't be recalculated until it is restored. */
  typeArchived: boolean;
  totalDoughG: string;
  factor: string;
  expectedOvenMinutes: number | null;
  ingredientCost: string;
  /** The ESTIMATED OVEN component, when an expected oven time was given. */
  ovenCost: string | null;
  lines: SavedCalculationLine[];
  createdByName: string;
};

export async function getCalculation(id: string): Promise<SavedCalculationDetail | null> {
  const row = await db.recipeCalculation.findUnique({
    where: { id },
    select: {
      ...rowSelect,
      recipeVersionId: true,
      totalDoughG: true,
      factor: true,
      expectedOvenMinutes: true,
      createdBy: { select: { name: true } },
      recipeVersion: {
        select: {
          versionNumber: true,
          archivedAt: true,
          recipe: { select: { id: true, name: true, archivedAt: true } },
        },
      },
    },
  });
  if (!row) return null;
  const lines = snapshotLinesSchema.parse(row.lines);
  const costs = savedCosts(lines, row.cookies, row.costSnapshots[0]?.meta);
  return {
    id: row.id,
    name: row.name,
    recipeId: row.recipeVersion.recipe.id,
    recipeName: row.recipeVersion.recipe.name,
    recipeVersionId: row.recipeVersionId,
    versionNumber: row.recipeVersion.versionNumber,
    versionArchived: row.recipeVersion.archivedAt !== null,
    typeArchived: row.recipeVersion.recipe.archivedAt !== null,
    cookies: row.cookies,
    cookieWeightG: row.cookieWeightG.toString(),
    totalDoughG: row.totalDoughG.toString(),
    factor: row.factor.toString(),
    expectedOvenMinutes: row.expectedOvenMinutes,
    ...costs,
    complete: lines.every((line) => line.lineCost !== null),
    lines,
    archived: row.archivedAt !== null,
    createdAt: row.createdAt.toISOString(),
    createdByName: row.createdBy.name,
  };
}

// ---------------------------------------------------------------------------
// Printable sheets (T6.5, ARCH §7.6)
// ---------------------------------------------------------------------------

export type SheetData = {
  title: string;
  recipeName: string;
  versionNumber: number;
  cookies: number;
  cookieWeightG: string;
  totalDoughG: string;
  lines: Pick<
    SavedCalculationLine,
    "ingredientId" | "name" | "unit" | "displayQty" | "costQty" | "unitCost" | "lineCost"
  >[];
  ingredientCost: string;
  expectedOvenMinutes: number | null;
  ovenCost: string | null;
  /** Ingredients, plus the oven when an expected oven time was given (D-41). */
  costPerCookie: string;
  complete: boolean;
  /** Saved sheets show when they were saved; temporary ones are "at today's prices". */
  savedAt: string | null;
};

/**
 * A temporary calculation's sheet, recomputed on the server from the URL (never trusted
 * totals). Null when the URL doesn't name a recipe or its inputs aren't valid.
 */
export async function getTemporarySheet(
  params: Omit<CalculatorParams, "costs">,
): Promise<SheetData | null> {
  const input = calculatorInputSchema.safeParse({
    cookies: params.cookies,
    cookieWeightG: params.weight,
  });
  if (!input.success) return null;
  const oven = expectedOvenMinutesField.safeParse(params.oven);
  if (!oven.success) return null;
  const { recipe, ovenRate } = await getCalculatorData(params);
  if (!recipe) return null;
  const result = scaleRecipe({
    lines: recipe.lines.map((line) => ({
      ingredientId: line.ingredientId,
      unit: line.baseUnit,
      qty: new Decimal(line.qty),
      unitCost: line.unitCost === null ? null : new Decimal(line.unitCost),
    })),
    baseDoughG: new Decimal(recipe.baseDoughG),
    cookies: input.data.cookies,
    cookieWeightG: new Decimal(input.data.cookieWeightG),
  });
  const total = estimatedTotal({
    ingredientCost: result.ingredientCost,
    cookies: input.data.cookies,
    ovenMinutes: oven.data,
    ovenRate: new Decimal(ovenRate),
  });
  return {
    title: recipe.recipeName,
    recipeName: recipe.recipeName,
    versionNumber: recipe.versionNumber,
    cookies: input.data.cookies,
    cookieWeightG: input.data.cookieWeightG,
    totalDoughG: result.totalDoughG.toFixed(),
    lines: result.lines.map((line, index) => ({
      ingredientId: line.ingredientId,
      name: recipe.lines[index]?.name ?? "",
      unit: line.unit,
      displayQty: line.displayQty.toFixed(),
      costQty: line.costQty.toFixed(),
      unitCost: recipe.lines[index]?.unitCost ?? null,
      lineCost: line.lineCost && line.lineCost.toFixed(),
    })),
    ingredientCost: result.ingredientCost.toFixed(),
    expectedOvenMinutes: oven.data,
    ovenCost: total.ovenCost && total.ovenCost.toFixed(),
    costPerCookie: total.costPerCookie.toFixed(),
    complete: result.complete,
    savedAt: null,
  };
}

/** A saved calculation's sheet, from its snapshot (D-40). */
export function sheetFromCalculation(calculation: SavedCalculationDetail): SheetData {
  return {
    title: calculation.name ?? calculation.recipeName,
    recipeName: calculation.recipeName,
    versionNumber: calculation.versionNumber,
    cookies: calculation.cookies,
    cookieWeightG: calculation.cookieWeightG,
    totalDoughG: calculation.totalDoughG,
    lines: calculation.lines,
    ingredientCost: calculation.ingredientCost,
    expectedOvenMinutes: calculation.expectedOvenMinutes,
    ovenCost: calculation.ovenCost,
    costPerCookie: calculation.costPerCookie,
    complete: calculation.complete,
    savedAt: calculation.createdAt,
  };
}
