// Recipe scaling for the calculator and baking (ARCHITECTURE §4.8). Pure: no I/O, no Prisma.
import { Decimal, type Decimal as DecimalValue } from "@/lib/decimal";
import type { BaseUnit } from "@/lib/units";

export type ScaleLineInput = {
  ingredientId: string;
  unit: BaseUnit;
  qty: DecimalValue;
  unitCost: DecimalValue | null;
};

export type ScaledLine = {
  ingredientId: string;
  unit: BaseUnit;
  /** What the sheet shows, e.g. 1.4 eggs. */
  displayQty: DecimalValue;
  /** What is costed and deducted: whole pieces, rounded up (D-01). */
  costQty: DecimalValue;
  /** null when the ingredient has no price. */
  lineCost: DecimalValue | null;
};

/** A whole number of at least 1 (cookies, packs). */
export function isCount(value: number): boolean {
  return value >= 1 && Math.floor(value) === value && value <= 1_000_000;
}

/**
 * Rounds a scaled piece count up to whole pieces. Rounding to 6 dp first stops a tail such as
 * 2.0000000001 turning 2 eggs into 3 (G-06).
 */
export function wholePieces(scaledQty: DecimalValue): DecimalValue {
  return scaledQty.toDecimalPlaces(6, Decimal.ROUND_HALF_UP).ceil();
}

/**
 * Scales a recipe to `cookies` × `cookieWeightG`. Each line is qty × total dough / base dough,
 * multiplied before dividing. The factor is shown, never used to compute lines.
 */
export function scaleRecipe(input: {
  lines: readonly ScaleLineInput[];
  baseDoughG: DecimalValue;
  cookies: number;
  cookieWeightG: DecimalValue;
}): {
  totalDoughG: DecimalValue;
  factor: DecimalValue;
  lines: ScaledLine[];
  ingredientCost: DecimalValue;
  costPerCookie: DecimalValue;
  complete: boolean;
} {
  if (!isCount(input.cookies)) {
    throw new RangeError("cookies must be a whole number of at least 1");
  }
  if (input.cookieWeightG.lte(0) || input.baseDoughG.lte(0)) {
    throw new RangeError("Weights must be more than 0");
  }
  const cookies = new Decimal(input.cookies);
  const totalDoughG = cookies.times(input.cookieWeightG);
  let ingredientCost = new Decimal(0);
  let complete = true;
  const lines = input.lines.map((line): ScaledLine => {
    const scaled = line.qty.times(totalDoughG).div(input.baseDoughG);
    const costQty = line.unit === "PIECE" ? wholePieces(scaled) : scaled;
    const lineCost = line.unitCost === null ? null : costQty.times(line.unitCost);
    if (lineCost === null) complete = false;
    else ingredientCost = ingredientCost.plus(lineCost);
    return {
      ingredientId: line.ingredientId,
      unit: line.unit,
      displayQty: scaled,
      costQty,
      lineCost,
    };
  });
  return {
    totalDoughG,
    factor: totalDoughG.div(input.baseDoughG),
    lines,
    ingredientCost,
    costPerCookie: ingredientCost.div(cookies),
    complete,
  };
}

export type StockShortage = {
  ingredientId: string;
  required: DecimalValue;
  available: DecimalValue;
  shortBy: DecimalValue;
};

/**
 * Required quantity per ingredient (Σ cost qty across lines) against stock (§4.8). Only a
 * warning: it never blocks the calculator.
 */
export function stockShortages(
  lines: readonly Pick<ScaledLine, "ingredientId" | "costQty">[],
  stock: ReadonlyMap<string, DecimalValue>,
): StockShortage[] {
  const required = new Map<string, DecimalValue>();
  for (const line of lines) {
    required.set(
      line.ingredientId,
      (required.get(line.ingredientId) ?? new Decimal(0)).plus(line.costQty),
    );
  }
  const shortages: StockShortage[] = [];
  for (const [ingredientId, qty] of required) {
    const available = stock.get(ingredientId) ?? new Decimal(0);
    if (qty.gt(available)) {
      shortages.push({ ingredientId, required: qty, available, shortBy: qty.minus(available) });
    }
  }
  return shortages;
}
