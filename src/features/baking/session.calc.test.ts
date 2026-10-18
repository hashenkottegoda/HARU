import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { G07, G08, G09, G11 } from "../../../tests/helpers/golden";
import { Decimal } from "@/lib/decimal";
import { formatLKR } from "@/lib/money";
import {
  allocateOven,
  consumptionForItem,
  itemCosts,
  ovenCost,
  sessionTotals,
} from "./session.calc";

const d = (value: string) => new Decimal(value);
const fixed = (values: Decimal[]) => values.map((v) => v.toFixed(4));

describe("golden examples", () => {
  it("G-07: Rs. 225 shared by dough weight 600 g : 900 g", () => {
    const cost = ovenCost({ ovenMinutes: G07.ovenMinutes, ovenRate: d(G07.ovenRate) });
    expect(cost.toFixed(4)).toBe(G07.ovenCost);
    expect(fixed(allocateOven(cost, G07.doughsG.map(d)))).toEqual(G07.shares);
  });

  it("G-08: Rs. 100 across three equal doughs, the leftover 0.0001 goes to the first", () => {
    const shares = allocateOven(d(G08.ovenCost), G08.doughsG.map(d));
    expect(fixed(shares)).toEqual(G08.shares);
    expect(shares.reduce((a, b) => a.plus(b), new Decimal(0)).toFixed(4)).toBe(G08.sum);
  });

  it("G-09: a single type takes all of the oven cost", () => {
    const cost = ovenCost({ ovenMinutes: G09.ovenMinutes, ovenRate: d(G09.ovenRate) });
    expect(fixed(allocateOven(cost, G09.doughsG.map(d)))).toEqual(G09.shares);
  });

  it("G-11: cost per cookie divides by cookies produced", () => {
    const item = itemCosts({
      ingredientCost: d(G11.ingredientCost),
      ovenCost: d(G11.ovenCost),
      cookiesProduced: G11.cookiesProduced,
      wasteCount: G11.wasteCount,
    });
    expect(formatLKR(item.costPerCookie)).toBe(G11.costPerCookie);
    expect(item.costPerCookie.toString().startsWith(G11.costPerCookieExactPrefix)).toBe(true);
    expect(item.saleableCount).toBe(G11.saleable);
    expect(formatLKR(item.costPerSaleable ?? "0")).toBe(G11.costPerSaleable);
    const session = sessionTotals({
      items: [{ ingredientCost: d(G11.ingredientCost), cookiesProduced: G11.cookiesProduced }],
      ovenCost: d(G11.ovenCost),
    });
    expect(formatLKR(session.costPerCookie)).toBe(G11.costPerCookie);
  });
});

describe("ovenCost", () => {
  it("allows zero minutes and rejects negative or fractional minutes", () => {
    expect(ovenCost({ ovenMinutes: 0, ovenRate: d("150") }).isZero()).toBe(true);
    expect(() => ovenCost({ ovenMinutes: -1, ovenRate: d("150") })).toThrow(RangeError);
    expect(() => ovenCost({ ovenMinutes: 1.5, ovenRate: d("150") })).toThrow(RangeError);
  });

  it("is exact for odd minutes", () => {
    expect(ovenCost({ ovenMinutes: 7, ovenRate: d("150") }).eq("17.5")).toBe(true);
  });
});

describe("allocateOven", () => {
  it("returns nothing for no items and rejects zero dough", () => {
    expect(allocateOven(d("10"), [])).toEqual([]);
    expect(() => allocateOven(d("10"), [d("0")])).toThrow(RangeError);
  });

  it("rounds a cost with more than 4 dp and still sums exactly", () => {
    const shares = allocateOven(d("10.00005"), [d("1"), d("2")]);
    expect(shares.reduce((a, b) => a.plus(b), new Decimal(0)).toFixed(4)).toBe("10.0001");
  });

  it("gives leftovers to the largest remainders first", () => {
    // 1/7, 2/7 and 4/7 of 1.0000 floor to 0.9999; 1/7 has the largest remainder (0.000057…).
    expect(fixed(allocateOven(d("1"), [d("1"), d("2"), d("4")]))).toEqual([
      "0.1429",
      "0.2857",
      "0.5714",
    ]);
  });

  it("property: shares always add up exactly to the rounded oven cost", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000_000 }),
        fc.array(fc.integer({ min: 1, max: 10_000_000 }), { minLength: 1, maxLength: 12 }),
        (cents, doughs) => {
          const cost = new Decimal(cents).div(10_000);
          const shares = allocateOven(
            cost,
            doughs.map((g) => new Decimal(g).div(10)),
          );
          const sum = shares.reduce((a, b) => a.plus(b), new Decimal(0));
          expect(sum.eq(cost.toDecimalPlaces(4))).toBe(true);
          for (const share of shares) expect(share.isNegative()).toBe(false);
        },
      ),
    );
  });
});

describe("itemCosts", () => {
  it("has no cost per saleable cookie when everything was wasted", () => {
    const item = itemCosts({
      ingredientCost: d("100"),
      ovenCost: d("0"),
      cookiesProduced: 4,
      wasteCount: 4,
    });
    expect(item.saleableCount).toBe(0);
    expect(item.costPerSaleable).toBeNull();
    expect(item.costPerCookie.eq(25)).toBe(true);
  });

  it("rejects invalid counts", () => {
    const base = { ingredientCost: d("1"), ovenCost: d("0") };
    expect(() => itemCosts({ ...base, cookiesProduced: 0, wasteCount: 0 })).toThrow(RangeError);
    expect(() => itemCosts({ ...base, cookiesProduced: 2, wasteCount: 3 })).toThrow(RangeError);
    expect(() => itemCosts({ ...base, cookiesProduced: 2, wasteCount: -1 })).toThrow(RangeError);
    expect(() => itemCosts({ ...base, cookiesProduced: 2, wasteCount: 0.5 })).toThrow(RangeError);
  });
});

describe("sessionTotals", () => {
  it("adds items and the oven cost", () => {
    const totals = sessionTotals({
      items: [
        { ingredientCost: d("600"), cookiesProduced: 12 },
        { ingredientCost: d("400"), cookiesProduced: 12 },
      ],
      ovenCost: d("225"),
    });
    expect(totals.ingredientCost.eq(1000)).toBe(true);
    expect(totals.totalCost.eq(1225)).toBe(true);
    expect(totals.totalCookies).toBe(24);
  });

  it("needs at least one cookie", () => {
    expect(() => sessionTotals({ items: [], ovenCost: d("0") })).toThrow(RangeError);
  });
});

describe("consumptionForItem", () => {
  it("deducts whole eggs, rounded up per item (D-01)", () => {
    const result = consumptionForItem({
      lines: [
        { ingredientId: "egg", unit: "PIECE", qty: d("1"), unitCost: null },
        { ingredientId: "flour", unit: "G", qty: d("300"), unitCost: null },
      ],
      baseDoughG: d("600"),
      cookiesProduced: 12,
      cookieWeightG: d("70"),
    });
    expect(result.doughG.eq(840)).toBe(true);
    expect(result.lines).toEqual([
      { ingredientId: "egg", scaledQty: d("1.4"), deductedQty: d("2") },
      { ingredientId: "flour", scaledQty: d("420"), deductedQty: d("420") },
    ]);
  });
});
