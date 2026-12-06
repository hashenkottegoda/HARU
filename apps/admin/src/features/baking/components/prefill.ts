import type { EditorVersion } from "../queries";

/** What a saved calculation offers a new session (the page reads it from the calculator). */
export type CalculationPrefill = {
  recipeId: string;
  recipeVersionId: string;
  cookies: number;
  cookieWeightG: string;
  expectedOvenMinutes: number | null;
};

/**
 * "Start from saved calculation" (M7): one item with the calculation's version, cookies and
 * weight, and its expected oven time if it had one. An archived version falls back to its cookie
 * type's current one (as "Recalculate" does); an archived cookie type gives no item (`null`).
 */
export function prefillFromCalculation(
  calculation: CalculationPrefill,
  versions: readonly EditorVersion[],
): {
  item: {
    recipeVersionId: string;
    cookieWeightG: string;
    cookiesProduced: string;
    wasteCount: string;
  };
  ovenHours: string;
  ovenMinutes: string;
  versionChanged: boolean;
} | null {
  const offered = versions.filter((version) => !version.archived);
  const version =
    offered.find((v) => v.id === calculation.recipeVersionId) ??
    offered.find((v) => v.recipeId === calculation.recipeId && v.isCurrent);
  if (!version) return null;
  const minutes = calculation.expectedOvenMinutes;
  return {
    item: {
      recipeVersionId: version.id,
      cookieWeightG: calculation.cookieWeightG,
      cookiesProduced: String(calculation.cookies),
      wasteCount: "0",
    },
    ovenHours: minutes === null ? "" : String(Math.floor(minutes / 60)),
    ovenMinutes: minutes === null ? "" : String(minutes % 60),
    versionChanged: version.id !== calculation.recipeVersionId,
  };
}
