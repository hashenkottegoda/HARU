import { describe, expect, it } from "vitest";
import { G10 } from "../../../tests/helpers/golden";
import { Decimal } from "@haru/domain/decimal";
import {
  baseDough,
  costPerCookie,
  estimatedDough,
  recipeCost,
  recipeCostSource,
  suggestedYield,
} from "./recipe.calc";

const d = (value: string) => new Decimal(value);

describe("estimatedDough", () => {
  it("G-10: Σ qty × grams per unit", () => {
    const lines = G10.lines.map((l) => ({ qty: d(l.qty), gramsPerUnit: d(l.gramsPerUnit) }));
    expect(estimatedDough(lines).eq(G10.estimatedDoughG)).toBe(true);
  });

  it("is 0 for no lines", () => {
    expect(estimatedDough([]).isZero()).toBe(true);
  });
});

describe("baseDough", () => {
  it("uses the measured weight when recorded, else the estimate", () => {
    expect(baseDough({ estimatedDoughG: d("651.5"), measuredDoughG: d("640") }).eq(640)).toBe(true);
    expect(baseDough({ estimatedDoughG: d("651.5"), measuredDoughG: null }).eq("651.5")).toBe(true);
  });
});

describe("recipeCost", () => {
  it("sums priced lines and flags missing prices", () => {
    expect(
      recipeCost([
        { qty: d("300"), unitCost: d("0.5") },
        { qty: d("2"), unitCost: d("60") },
      ]),
    ).toEqual({
      total: d("270"),
      complete: true,
    });
    const partial = recipeCost([
      { qty: d("300"), unitCost: d("0.5") },
      { qty: d("2"), unitCost: null },
    ]);
    expect(partial.total.eq(150)).toBe(true);
    expect(partial.complete).toBe(false);
  });
});

describe("costPerCookie and suggestedYield", () => {
  it("costs a standard cookie from the base dough", () => {
    const result = costPerCookie({
      recipeCost: d("600"),
      baseDoughG: d("600"),
      standardCookieWeightG: d("50"),
    });
    expect(result.perGram.eq(1)).toBe(true);
    expect(result.perCookie.eq(50)).toBe(true);
  });

  it("suggests floor(base dough / cookie weight)", () => {
    expect(suggestedYield({ baseDoughG: d("651.5"), standardCookieWeightG: d("50") })).toBe(13);
    expect(suggestedYield({ baseDoughG: d("600"), standardCookieWeightG: d("50") })).toBe(12);
  });
});

describe("recipeCostSource", () => {
  it.each([
    [["WAC", "WAC"], "WAC"],
    [["WAC", "LATEST_PRICE"], "LATEST_PRICE"],
    [["LATEST_PRICE", "NONE", "WAC"], "NONE"],
    [[], "WAC"],
  ] as const)("%j → %s", (sources, expected) => {
    expect(recipeCostSource(sources)).toBe(expected);
  });
});
