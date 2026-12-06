import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { G01, G02, G03, G06, G09 } from "../../../tests/helpers/golden";
import { Decimal } from "@haru/domain/decimal";
import { formatFactor, formatLKR } from "@haru/domain/money";
import {
  estimatedTotal,
  isCount,
  ovenCost,
  scaleRecipe,
  stockShortages,
  wholePieces,
  type ScaleLineInput,
} from "./scale.calc";

const d = (value: string) => new Decimal(value);
const egg = (qty: string, unitCost: string | null = null): ScaleLineInput => ({
  ingredientId: "egg",
  unit: "PIECE",
  qty: d(qty),
  unitCost: unitCost === null ? null : d(unitCost),
});

describe("golden examples", () => {
  it.each([G01, G02])("G-01/G-02: $cookies × $cookieWeightG g from $baseDoughG g", (g) => {
    const result = scaleRecipe({
      lines: [],
      baseDoughG: d(g.baseDoughG),
      cookies: g.cookies,
      cookieWeightG: d(g.cookieWeightG),
    });
    expect(result.totalDoughG.eq(g.totalDoughG)).toBe(true);
    expect(formatFactor(result.factor)).toBe(g.factor);
  });

  it("G-03: 1 egg at factor 1.4 shows 1.4, costs 2", () => {
    const result = scaleRecipe({
      lines: [egg(G03.eggQty, G03.eggWac)],
      baseDoughG: d(G03.baseDoughG),
      cookies: G03.cookies,
      cookieWeightG: d(G03.cookieWeightG),
    });
    const [line] = result.lines;
    expect(line?.displayQty.eq(G03.displayQty)).toBe(true);
    expect(line?.costQty.eq(G03.costQty)).toBe(true);
    expect(formatLKR(line?.lineCost ?? "0")).toBe(G03.lineCost);
  });

  it.each([G06.small, G06.large])(
    "G-06: $eggs eggs in $baseDoughG g scaled to $cookies × $cookieWeightG g",
    (g) => {
      const result = scaleRecipe({
        lines: [egg(g.eggs)],
        baseDoughG: d(g.baseDoughG),
        cookies: g.cookies,
        cookieWeightG: d(g.cookieWeightG),
      });
      const [line] = result.lines;
      expect(line?.displayQty.eq(g.scaled)).toBe(true);
      expect(line?.costQty.toString()).toBe(g.costQty);
    },
  );
});

describe("wholePieces", () => {
  it("rounds to 6 dp before rounding up", () => {
    expect(wholePieces(d("2.0000000001")).toString()).toBe("2");
    expect(wholePieces(d("2.0000004")).toString()).toBe("2");
    expect(wholePieces(d("2.000001")).toString()).toBe("3");
    expect(wholePieces(d("1.4")).toString()).toBe("2");
  });
});

describe("scaleRecipe", () => {
  it("keeps g and ml lines fractional and sums the cost", () => {
    const result = scaleRecipe({
      lines: [
        { ingredientId: "flour", unit: "G", qty: d("300"), unitCost: d("0.5") },
        { ingredientId: "milk", unit: "ML", qty: d("50"), unitCost: null },
      ],
      baseDoughG: d("600"),
      cookies: 12,
      cookieWeightG: d("70"),
    });
    expect(result.lines[0]?.costQty.eq(420)).toBe(true);
    expect(result.lines[1]?.displayQty.eq(70)).toBe(true);
    expect(result.lines[1]?.lineCost).toBeNull();
    expect(result.ingredientCost.eq(210)).toBe(true);
    expect(result.costPerCookie.eq("17.5")).toBe(true);
    expect(result.complete).toBe(false);
  });

  it("rejects invalid cookie counts and weights", () => {
    const base = { lines: [], baseDoughG: d("600"), cookieWeightG: d("50") };
    expect(() => scaleRecipe({ ...base, cookies: 0 })).toThrow(RangeError);
    expect(() => scaleRecipe({ ...base, cookies: 1.5 })).toThrow(RangeError);
    expect(() => scaleRecipe({ ...base, cookies: 1, cookieWeightG: d("0") })).toThrow(RangeError);
    expect(() => scaleRecipe({ ...base, cookies: 1, baseDoughG: d("0") })).toThrow(RangeError);
  });

  const qty4dp = fc.integer({ min: 1, max: 100_000_000 }).map((n) => new Decimal(n).div(10_000));

  it("property: scaling to the base dough returns the original quantities", () => {
    fc.assert(
      fc.property(qty4dp, fc.integer({ min: 1, max: 500 }), qty4dp, (qty, cookies, weight) => {
        const base = weight.times(cookies);
        const result = scaleRecipe({
          lines: [{ ingredientId: "x", unit: "G", qty, unitCost: null }],
          baseDoughG: base,
          cookies,
          cookieWeightG: weight,
        });
        expect(result.factor.eq(1)).toBe(true);
        expect(result.lines[0]?.displayQty.eq(qty)).toBe(true);
      }),
    );
  });

  it("property: for pieces, cost qty ≥ display qty and the gap is under 1", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 24 }),
        fc.integer({ min: 1, max: 500 }),
        qty4dp,
        qty4dp,
        (eggs, cookies, weight, base) => {
          const result = scaleRecipe({
            lines: [egg(String(eggs))],
            baseDoughG: base,
            cookies,
            cookieWeightG: weight,
          });
          const [line] = result.lines;
          if (!line) throw new Error("no line");
          expect(line.costQty.gte(line.displayQty.toDecimalPlaces(6, Decimal.ROUND_HALF_UP))).toBe(
            true,
          );
          expect(line.costQty.minus(line.displayQty).lt(1)).toBe(true);
          expect(line.costQty.isInteger()).toBe(true);
        },
      ),
    );
  });
});

describe("stockShortages", () => {
  it("sums cost quantities per ingredient and reports what is short", () => {
    const shortages = stockShortages(
      [
        { ingredientId: "egg", costQty: d("2") },
        { ingredientId: "egg", costQty: d("3") },
        { ingredientId: "flour", costQty: d("100") },
        { ingredientId: "sugar", costQty: d("10") },
      ],
      new Map([
        ["egg", d("4")],
        ["flour", d("100")],
      ]),
    );
    expect(shortages).toEqual([
      { ingredientId: "egg", required: d("5"), available: d("4"), shortBy: d("1") },
      { ingredientId: "sugar", required: d("10"), available: d("0"), shortBy: d("10") },
    ]);
  });
});

describe("isCount", () => {
  it("accepts whole numbers from 1", () => {
    expect([1, 2, 1_000_000].map(isCount)).toEqual([true, true, true]);
    expect([0, -1, 1.5, Number.NaN, Infinity, 1_000_001].map(isCount)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe("estimatedTotal (expected oven time, §4.10)", () => {
  it("adds G-09's oven share: 45 min × Rs. 150/h = Rs. 112.50 to Rs. 351.00 for 12 cookies", () => {
    const result = estimatedTotal({
      ingredientCost: d("351"),
      cookies: 12,
      ovenMinutes: G09.ovenMinutes,
      ovenRate: d(G09.ovenRate),
    });
    expect(result.ovenCost?.toString()).toBe("112.5");
    expect(result.totalCost.toString()).toBe("463.5");
    expect(result.costPerCookie.toString()).toBe("38.625");
    expect(ovenCost({ ovenMinutes: 45, ovenRate: d("150") }).toString()).toBe("112.5");
  });

  it("is the ingredient cost alone without oven minutes, and adds nothing for 0 minutes", () => {
    expect(
      estimatedTotal({
        ingredientCost: d("351"),
        cookies: 12,
        ovenMinutes: null,
        ovenRate: d("150"),
      }),
    ).toEqual({ ovenCost: null, totalCost: d("351"), costPerCookie: d("29.25") });
    const zero = estimatedTotal({
      ingredientCost: d("351"),
      cookies: 12,
      ovenMinutes: 0,
      ovenRate: d("150"),
    });
    expect([zero.ovenCost?.toString(), zero.costPerCookie.toString()]).toEqual(["0", "29.25"]);
  });

  it("rejects a cookie count that isn't a whole number of at least 1", () => {
    expect(() =>
      estimatedTotal({ ingredientCost: d("1"), cookies: 0, ovenMinutes: null, ovenRate: d("150") }),
    ).toThrow(RangeError);
  });
});
