// Baking session costs and oven allocation (ARCHITECTURE §4.9). Pure: no I/O, no Prisma.
import { Decimal, SCALE, roundTo, type Decimal as DecimalValue } from "@haru/domain/decimal";
import {
  isCount,
  ovenCost,
  scaleRecipe,
  type ScaleLineInput,
} from "@/features/calculator/scale.calc";

// The oven formula lives with the calculator's scaling, which baking already builds on, so the
// calculator's expected oven time (§4.10) can use it without importing baking.
export { ovenCost } from "@/features/calculator/scale.calc";

const STEP = new Decimal(1).div(new Decimal(10).pow(SCALE.money));

/**
 * Splits the oven cost across items in proportion to raw dough weight (G-07), rounded to 4 dp
 * with the largest-remainder method so the shares add up exactly to the rounded oven cost (G-08).
 * Ties go to the earlier item. A single item gets all of it (G-09).
 */
export function allocateOven(cost: DecimalValue, doughsG: readonly DecimalValue[]): DecimalValue[] {
  if (doughsG.length === 0) return [];
  if (doughsG.some((dough) => dough.lte(0)))
    throw new RangeError("Dough weights must be more than 0");
  const total = roundTo(cost, SCALE.money);
  const totalDough = doughsG.reduce((sum, dough) => sum.plus(dough), new Decimal(0));
  const items = doughsG.map((dough, index) => {
    const exact = total.times(dough).div(totalDough);
    const share = exact.toDecimalPlaces(SCALE.money, Decimal.ROUND_DOWN);
    return { index, share, remainder: exact.minus(share) };
  });
  const allocated = items.reduce((sum, item) => sum.plus(item.share), new Decimal(0));
  const leftover = total.minus(allocated).div(STEP).round().toNumber();
  // Stable sort: equal remainders keep their order, so the earlier item wins a tie.
  const byRemainder = [...items].sort((a, b) => b.remainder.comparedTo(a.remainder));
  for (const item of byRemainder.slice(0, leftover)) item.share = item.share.plus(STEP);
  return items.map((item) => item.share);
}

/** One item's costs (§4.9). Cost per cookie divides by cookies produced (D-03). */
export function itemCosts(input: {
  ingredientCost: DecimalValue;
  ovenCost: DecimalValue;
  cookiesProduced: number;
  wasteCount: number;
}): {
  totalCost: DecimalValue;
  saleableCount: number;
  costPerCookie: DecimalValue;
  costPerSaleable: DecimalValue | null;
} {
  const { cookiesProduced, wasteCount } = input;
  if (!isCount(cookiesProduced)) throw new RangeError("Cookies produced must be at least 1");
  if (!(wasteCount >= 0) || Math.floor(wasteCount) !== wasteCount || wasteCount > cookiesProduced) {
    throw new RangeError("Waste must be a whole number between 0 and cookies produced");
  }
  const totalCost = input.ingredientCost.plus(input.ovenCost);
  const saleableCount = cookiesProduced - wasteCount;
  return {
    totalCost,
    saleableCount,
    costPerCookie: totalCost.div(cookiesProduced),
    costPerSaleable: saleableCount === 0 ? null : totalCost.div(saleableCount),
  };
}

/** Session totals: Σ ingredient cost + oven cost, per cookie produced (G-11). */
export function sessionTotals(input: {
  items: readonly { ingredientCost: DecimalValue; cookiesProduced: number }[];
  ovenCost: DecimalValue;
}): {
  ingredientCost: DecimalValue;
  totalCost: DecimalValue;
  totalCookies: number;
  costPerCookie: DecimalValue;
} {
  const ingredientCost = input.items.reduce(
    (sum, item) => sum.plus(item.ingredientCost),
    new Decimal(0),
  );
  const totalCookies = input.items.reduce((sum, item) => sum + item.cookiesProduced, 0);
  if (totalCookies < 1) throw new RangeError("A session needs at least one cookie");
  const totalCost = ingredientCost.plus(input.ovenCost);
  return { ingredientCost, totalCost, totalCookies, costPerCookie: totalCost.div(totalCookies) };
}

/**
 * What one item takes from stock (§4.9): the recipe scaled to cookies produced. Pieces are
 * deducted whole, rounded up per item (D-01).
 */
export function consumptionForItem(input: {
  lines: readonly ScaleLineInput[];
  baseDoughG: DecimalValue;
  cookiesProduced: number;
  cookieWeightG: DecimalValue;
}): {
  doughG: DecimalValue;
  lines: { ingredientId: string; scaledQty: DecimalValue; deductedQty: DecimalValue }[];
} {
  const scaled = scaleRecipe({
    lines: input.lines,
    baseDoughG: input.baseDoughG,
    cookies: input.cookiesProduced,
    cookieWeightG: input.cookieWeightG,
  });
  return {
    doughG: scaled.totalDoughG,
    lines: scaled.lines.map((line) => ({
      ingredientId: line.ingredientId,
      scaledQty: line.displayQty,
      deductedQty: line.costQty,
    })),
  };
}

export type SessionItemInput = {
  lines: readonly ScaleLineInput[];
  baseDoughG: DecimalValue;
  cookieWeightG: DecimalValue;
  cookiesProduced: number;
  wasteCount: number;
};

/**
 * A whole session's estimate (§4.9, §4.10): each item scaled to its cookies produced, the oven
 * split by raw dough weight, and the totals. Used by the draft editor's live preview and by the
 * server when it saves the draft, so both show the same numbers. Nothing is rounded but the oven
 * shares (to 4 dp, so they add up exactly).
 */
export function estimateSession(input: {
  items: readonly SessionItemInput[];
  ovenMinutes: number;
  ovenRate: DecimalValue;
}) {
  if (input.items.length === 0) throw new RangeError("A session needs at least one item");
  const scaled = input.items.map((item) =>
    scaleRecipe({
      lines: item.lines,
      baseDoughG: item.baseDoughG,
      cookies: item.cookiesProduced,
      cookieWeightG: item.cookieWeightG,
    }),
  );
  const oven = roundTo(
    ovenCost({ ovenMinutes: input.ovenMinutes, ovenRate: input.ovenRate }),
    SCALE.money,
  );
  const shares = allocateOven(
    oven,
    scaled.map((result) => result.totalDoughG),
  );
  const items = input.items.map((item, index) => {
    const result = scaled[index];
    const share = shares[index];
    if (!result || !share) throw new Error("An item has no estimate");
    return {
      ...result,
      ovenCost: share,
      ...itemCosts({
        ingredientCost: result.ingredientCost,
        ovenCost: share,
        cookiesProduced: item.cookiesProduced,
        wasteCount: item.wasteCount,
      }),
    };
  });
  const totals = sessionTotals({
    items: items.map((item, index) => ({
      ingredientCost: item.ingredientCost,
      cookiesProduced: input.items[index]?.cookiesProduced ?? 0,
    })),
    ovenCost: oven,
  });
  const saleableCount = items.reduce((sum, item) => sum + item.saleableCount, 0);
  return {
    items,
    ovenCost: oven,
    ...totals,
    saleableCount,
    costPerSaleable: saleableCount === 0 ? null : totals.totalCost.div(saleableCount),
    complete: items.every((item) => item.complete),
  };
}
