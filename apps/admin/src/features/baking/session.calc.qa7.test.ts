// QA M7 (independent): estimateSession golden examples (ARCH §4.8, §4.9, §8.2 G-03, G-06,
// G-07, G-08, G-09, G-11) plus largest-remainder cases that are not ties. Expected values are
// computed by hand in the comments.
import { describe, expect, it } from "vitest";
import { Decimal } from "@haru/domain/decimal";
import { formatLKR } from "@haru/domain/money";
import { estimateSession, type SessionItemInput } from "./session.calc";

const d = (value: string) => new Decimal(value);

/** A flour-only item: base dough = qty, priced per gram. */
function flourItem(
  doughG: string,
  cookies: number,
  weightG: string,
  unitCost: string | null = "1",
  wasteCount = 0,
): SessionItemInput {
  return {
    lines: [
      {
        ingredientId: "flour",
        unit: "G",
        qty: d(doughG),
        unitCost: unitCost === null ? null : d(unitCost),
      },
    ],
    baseDoughG: d(doughG),
    cookieWeightG: d(weightG),
    cookiesProduced: cookies,
    wasteCount,
  };
}

const shares = (result: ReturnType<typeof estimateSession>) =>
  result.items.map((item) => item.ovenCost.toFixed(4));

describe("estimateSession oven allocation", () => {
  it("G-07: 90 min at Rs. 150 = Rs. 225 split 600 g : 900 g → Rs. 90 + Rs. 135", () => {
    const result = estimateSession({
      items: [flourItem("600", 12, "50"), flourItem("900", 12, "75")],
      ovenMinutes: 90,
      ovenRate: d("150"),
    });
    expect(result.ovenCost.toFixed(4)).toBe("225.0000");
    expect(shares(result)).toEqual(["90.0000", "135.0000"]);
  });

  it("G-08: Rs. 100 (40 min) over three equal doughs → 33.3334 + 33.3333 + 33.3333", () => {
    const result = estimateSession({
      items: [flourItem("600", 12, "50"), flourItem("600", 12, "50"), flourItem("600", 12, "50")],
      ovenMinutes: 40,
      ovenRate: d("150"),
    });
    expect(shares(result)).toEqual(["33.3334", "33.3333", "33.3333"]);
  });

  it("gives the leftover to the largest remainder, not the first item", () => {
    // Rs. 100 over 100 : 200 : 400 g (700 g). Exact: 14.2857142…, 28.5714285…, 57.1428571….
    // Floors 14.2857 + 28.5714 + 57.1428 = 99.9999; remainders 0.0000142, 0.0000285, 0.0000571
    // → the 400 g item gets the 0.0001: 57.1429.
    const result = estimateSession({
      items: [flourItem("100", 2, "50"), flourItem("200", 4, "50"), flourItem("400", 8, "50")],
      ovenMinutes: 40,
      ovenRate: d("150"),
    });
    expect(shares(result)).toEqual(["14.2857", "28.5714", "57.1429"]);
  });

  it("hands out several leftovers, ties to the earlier items", () => {
    // Rs. 100 over six equal doughs: 16.6666… each. Floors sum to 99.9996, so 4 × 0.0001 go to
    // the first four (equal remainders).
    const items = Array.from({ length: 6 }, () => flourItem("600", 12, "50"));
    const result = estimateSession({ items, ovenMinutes: 40, ovenRate: d("150") });
    expect(shares(result)).toEqual([
      "16.6667",
      "16.6667",
      "16.6667",
      "16.6667",
      "16.6666",
      "16.6666",
    ]);
    const sum = result.items.reduce((total, item) => total.plus(item.ovenCost), d("0"));
    expect(sum.toFixed(4)).toBe("100.0000");
  });

  it("splits by raw dough (cookies × weight), not by cookie count or recipe base", () => {
    // Same recipe (base 600 g): 10 × 30 g = 300 g and 5 × 120 g = 600 g → 1 : 2 of Rs. 225.
    const result = estimateSession({
      items: [flourItem("600", 10, "30"), flourItem("600", 5, "120")],
      ovenMinutes: 90,
      ovenRate: d("150"),
    });
    expect(shares(result)).toEqual(["75.0000", "150.0000"]);
  });

  it("G-09: a single type takes all of 45 min = Rs. 112.50", () => {
    const result = estimateSession({
      items: [flourItem("600", 12, "50")],
      ovenMinutes: 45,
      ovenRate: d("150"),
    });
    expect(shares(result)).toEqual(["112.5000"]);
    expect(result.ovenCost.toFixed(4)).toBe("112.5000");
  });

  it("rounds an oven cost of a third of a cent before splitting, shares still add up", () => {
    // 1 min at Rs. 150.0001/h = 2.500001666… → Rs. 2.5000 (4 dp), split 1 : 1 → 1.25 each.
    const result = estimateSession({
      items: [flourItem("600", 12, "50"), flourItem("600", 12, "50")],
      ovenMinutes: 1,
      ovenRate: d("150.0001"),
    });
    expect(result.ovenCost.toFixed(4)).toBe("2.5000");
    expect(shares(result)).toEqual(["1.2500", "1.2500"]);
  });

  it("0 oven minutes gives every item Rs. 0", () => {
    const result = estimateSession({
      items: [flourItem("600", 12, "50"), flourItem("900", 12, "75")],
      ovenMinutes: 0,
      ovenRate: d("150"),
    });
    expect(shares(result)).toEqual(["0.0000", "0.0000"]);
    expect(result.totalCost.toFixed(4)).toBe("1500.0000");
  });
});

describe("estimateSession item and session costs", () => {
  it("G-11: Rs. 1,000 ingredients + Rs. 225 oven, 24 produced, 2 wasted", () => {
    // One piece line costing Rs. 1,000 per 1,200 g of dough; 24 × 50 g = 1,200 g → 1 piece.
    const result = estimateSession({
      items: [
        {
          lines: [{ ingredientId: "box", unit: "PIECE", qty: d("1"), unitCost: d("1000") }],
          baseDoughG: d("1200"),
          cookieWeightG: d("50"),
          cookiesProduced: 24,
          wasteCount: 2,
        },
      ],
      ovenMinutes: 90,
      ovenRate: d("150"),
    });
    const [item] = result.items;
    expect(item?.ingredientCost.toFixed(4)).toBe("1000.0000");
    expect(item?.totalCost.toFixed(4)).toBe("1225.0000");
    expect(item?.saleableCount).toBe(22);
    // 1225 / 24 = 51.041666…; 1225 / 22 = 55.681818…
    expect(item?.costPerCookie.toFixed(6)).toBe("51.041667");
    expect(formatLKR(item?.costPerCookie ?? d("0"))).toBe("Rs. 51.04");
    expect(formatLKR(item?.costPerSaleable ?? d("0"))).toBe("Rs. 55.68");
    expect(result.totalCookies).toBe(24);
    expect(result.saleableCount).toBe(22);
    expect(formatLKR(result.costPerCookie)).toBe("Rs. 51.04");
    expect(formatLKR(result.costPerSaleable ?? d("0"))).toBe("Rs. 55.68");
  });

  it("G-03 in a session: 1 egg in 600 g scaled to 12 × 70 g is 1.4 shown, 2 costed", () => {
    // Flour 550 g @ Rs. 0.80 → 550 × 1.4 = 770 g = Rs. 616; egg 2 × Rs. 60 = Rs. 120 → Rs. 736.
    const result = estimateSession({
      items: [
        {
          lines: [
            { ingredientId: "flour", unit: "G", qty: d("550"), unitCost: d("0.8") },
            { ingredientId: "egg", unit: "PIECE", qty: d("1"), unitCost: d("60") },
          ],
          baseDoughG: d("600"),
          cookieWeightG: d("70"),
          cookiesProduced: 12,
          wasteCount: 0,
        },
      ],
      ovenMinutes: 0,
      ovenRate: d("150"),
    });
    const egg = result.items[0]?.lines[1];
    expect(egg?.displayQty.toFixed(4)).toBe("1.4000");
    expect(egg?.costQty.toFixed(4)).toBe("2.0000");
    expect(result.items[0]?.ingredientCost.toFixed(4)).toBe("736.0000");
  });

  it("G-06 in a session: 3 eggs in 900 g scaled to 300 g costs 1 egg, not 2", () => {
    const result = estimateSession({
      items: [
        {
          lines: [{ ingredientId: "egg", unit: "PIECE", qty: d("3"), unitCost: d("60") }],
          baseDoughG: d("900"),
          cookieWeightG: d("50"),
          cookiesProduced: 6,
          wasteCount: 0,
        },
      ],
      ovenMinutes: 0,
      ovenRate: d("150"),
    });
    expect(result.items[0]?.lines[0]?.costQty.toFixed(4)).toBe("1.0000");
    expect(result.items[0]?.ingredientCost.toFixed(4)).toBe("60.0000");
  });

  it("rounds pieces up per item: two items of 0.5 egg each cost 2 eggs, not 1", () => {
    // Each: 1 egg in 600 g, 6 × 50 g = 300 g → 0.5 egg → 1 egg (Rs. 60). Two items → Rs. 120.
    const egg = (): SessionItemInput => ({
      lines: [{ ingredientId: "egg", unit: "PIECE", qty: d("1"), unitCost: d("60") }],
      baseDoughG: d("600"),
      cookieWeightG: d("50"),
      cookiesProduced: 6,
      wasteCount: 0,
    });
    const result = estimateSession({ items: [egg(), egg()], ovenMinutes: 0, ovenRate: d("150") });
    expect(result.ingredientCost.toFixed(4)).toBe("120.0000");
  });

  it("all wasted: no cost per saleable cookie, item and session", () => {
    const result = estimateSession({
      items: [flourItem("600", 12, "50", "1", 12)],
      ovenMinutes: 60,
      ovenRate: d("150"),
    });
    expect(result.items[0]?.costPerSaleable).toBeNull();
    expect(result.costPerSaleable).toBeNull();
    // (600 + 150) / 12 = 62.5
    expect(result.costPerCookie.toFixed(4)).toBe("62.5000");
  });

  it("a missing price makes the estimate incomplete but still allocates the oven", () => {
    const result = estimateSession({
      items: [flourItem("600", 12, "50"), flourItem("600", 12, "50", null)],
      ovenMinutes: 90,
      ovenRate: d("150"),
    });
    expect(result.complete).toBe(false);
    expect(result.items.map((item) => item.complete)).toEqual([true, false]);
    expect(shares(result)).toEqual(["112.5000", "112.5000"]);
    // 600 + 0 (unpriced) + 225
    expect(result.totalCost.toFixed(4)).toBe("825.0000");
  });

  it("session cost per cookie divides the session total by all cookies produced", () => {
    // Items: 600 g × Rs. 1 (12 cookies) and 900 g × Rs. 1 (12 cookies); oven Rs. 225.
    // (1,500 + 225) / 24 = 71.875
    const result = estimateSession({
      items: [flourItem("600", 12, "50", "1", 1), flourItem("900", 12, "75", "1", 2)],
      ovenMinutes: 90,
      ovenRate: d("150"),
    });
    expect(result.costPerCookie.toFixed(4)).toBe("71.8750");
    expect(result.saleableCount).toBe(21);
    // 1,725 / 21 = 82.142857…
    expect(result.costPerSaleable?.toFixed(6)).toBe("82.142857");
  });
});
