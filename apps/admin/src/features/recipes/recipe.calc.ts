// Recipe dough weight and cost (ARCHITECTURE §4.7). Pure: no I/O, no Prisma.
import { Decimal, type Decimal as DecimalValue } from "@haru/domain/decimal";
import { doughGrams } from "@/lib/units";
import type { UnitCostSource } from "@/features/inventory/stock.calc";

export type DoughLine = { qty: DecimalValue; gramsPerUnit: DecimalValue };
export type CostedLine = { qty: DecimalValue; unitCost: DecimalValue | null };

/** Σ qty × grams per unit (G-10). */
export function estimatedDough(lines: readonly DoughLine[]): DecimalValue {
  return lines.reduce(
    (sum, line) => sum.plus(doughGrams(line.qty, line.gramsPerUnit)),
    new Decimal(0),
  );
}

/** The measured dough weight if recorded, otherwise the estimate. */
export function baseDough(input: {
  estimatedDoughG: DecimalValue;
  measuredDoughG: DecimalValue | null;
}): DecimalValue {
  return input.measuredDoughG ?? input.estimatedDoughG;
}

/**
 * Σ qty × unit cost. Lines without a price add nothing and make the total `complete: false`,
 * so the UI can flag it (§4.6).
 */
export function recipeCost(lines: readonly CostedLine[]): {
  total: DecimalValue;
  complete: boolean;
} {
  let total = new Decimal(0);
  let complete = true;
  for (const line of lines) {
    if (line.unitCost === null) complete = false;
    else total = total.plus(line.qty.times(line.unitCost));
  }
  return { total, complete };
}

/** Cost per gram and per standard cookie for a recipe cost and base dough weight. */
export function costPerCookie(input: {
  recipeCost: DecimalValue;
  baseDoughG: DecimalValue;
  standardCookieWeightG: DecimalValue;
}): { perGram: DecimalValue; perCookie: DecimalValue } {
  // Multiply before dividing, so the per-cookie figure isn't built on a rounded per-gram one.
  return {
    perGram: input.recipeCost.div(input.baseDoughG),
    perCookie: input.recipeCost.times(input.standardCookieWeightG).div(input.baseDoughG),
  };
}

/** floor(base dough / standard cookie weight): pre-fills the expected yield. */
export function suggestedYield(input: {
  baseDoughG: DecimalValue;
  standardCookieWeightG: DecimalValue;
}): number {
  return input.baseDoughG.div(input.standardCookieWeightG).floor().toNumber();
}

/**
 * The cost source for a whole recipe: its weakest line's (§4.6). `NONE` if any line has no
 * price, else `LATEST_PRICE` if any line is priced from a pack size, else `WAC`.
 */
export function recipeCostSource(sources: readonly UnitCostSource[]): UnitCostSource {
  if (sources.includes("NONE")) return "NONE";
  return sources.includes("LATEST_PRICE") ? "LATEST_PRICE" : "WAC";
}
