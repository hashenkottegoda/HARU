// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { G10 } from "../../../../tests/helpers/golden";
import { RecipeCostPanel, liveEstimate, type EditorIngredient } from "./RecipeCostPanel";

// G-10's ingredients priced at Rs. 0.30/g flour, 1.80/g butter, 0.40/ml milk, 60 per egg.
const INGREDIENTS: EditorIngredient[] = [
  {
    id: "flour",
    name: "Flour",
    baseUnit: "G",
    gramsPerUnit: "1",
    unitCost: "0.3",
    costSource: "WAC",
  },
  {
    id: "butter",
    name: "Butter",
    baseUnit: "G",
    gramsPerUnit: "1",
    unitCost: "1.8",
    costSource: "LATEST_PRICE",
  },
  {
    id: "milk",
    name: "Milk",
    baseUnit: "ML",
    gramsPerUnit: "1.03",
    unitCost: "0.4",
    costSource: "WAC",
  },
  {
    id: "eggs",
    name: "Eggs",
    baseUnit: "PIECE",
    gramsPerUnit: "50",
    unitCost: "60",
    costSource: "WAC",
  },
];
const UNITS = { flour: "g", butter: "g", milk: "ml", eggs: "piece" } as const;

function g10(ingredients = INGREDIENTS, overrides: { measured?: string; weight?: string } = {}) {
  return liveEstimate({
    lines: G10.lines.map((line) => ({
      ingredientId: line.name,
      qty: line.qty,
      unit: UNITS[line.name as keyof typeof UNITS],
    })),
    byId: new Map(ingredients.map((ingredient) => [ingredient.id, ingredient])),
    measuredDoughG: overrides.measured ?? "",
    standardCookieWeightG: overrides.weight ?? "50",
  });
}

function shown(estimate: ReturnType<typeof liveEstimate>) {
  render(<RecipeCostPanel estimate={estimate} />);
  const panel = screen.getByRole("region", { name: "Estimate" });
  return Object.fromEntries(
    within(panel)
      .getAllByRole("term")
      .map((term) => [term.textContent, term.nextElementSibling?.textContent]),
  );
}

describe("liveEstimate and RecipeCostPanel", () => {
  it("reproduces G-10 and costs it: Rs. 590 over 651.5 g, Rs. 45.28 per 50 g cookie", () => {
    const estimate = g10();
    expect(estimate.lines.map((line) => line.lineCost?.toString())).toEqual([
      "90",
      "360",
      "20",
      "120",
    ]);
    expect(shown(estimate)).toEqual({
      "Estimated dough": "651.5 g",
      "Base dough (using estimate)": "651.5 g",
      "Recipe cost": "Rs. 590.00",
      // 590 / 651.5 = 0.90560…
      "Cost per gram": "Rs. 0.91 (Rs. 905.60 / kg)",
      "Cost per cookie": "Rs. 45.28",
    });
    expect(screen.getByText("Latest pack price")).toBeTruthy();
    expect(screen.queryByText(/no price/)).toBeNull();
  });

  it("leaves out an unpriced line and flags the totals", () => {
    const noMilkPrice = INGREDIENTS.map((i) =>
      i.id === "milk" ? { ...i, unitCost: null, costSource: "NONE" as const } : i,
    );
    const estimate = g10(noMilkPrice);
    expect(estimate.complete).toBe(false);
    expect(shown(estimate)).toMatchObject({
      "Recipe cost": "Rs. 570.00",
      "Cost per cookie": "Rs. 43.75",
    });
    expect(screen.getByText("Missing prices")).toBeTruthy();
    expect(screen.getByText(/Some ingredients have no price/)).toBeTruthy();
  });

  it("uses the measured dough weight when given, and labels it", () => {
    // 590 × 50 / 600
    expect(shown(g10(INGREDIENTS, { measured: "600" }))).toMatchObject({
      "Estimated dough": "651.5 g",
      "Base dough (measured)": "600.0 g",
      "Cost per cookie": "Rs. 49.17",
    });
  });

  it("counts a quantity that doesn't parse yet as 0 and shows no per-cookie cost without a weight", () => {
    const estimate = liveEstimate({
      lines: [
        { ingredientId: "flour", qty: "300", unit: "g" },
        { ingredientId: "eggs", qty: "1.5", unit: "piece" },
      ],
      byId: new Map(INGREDIENTS.map((i) => [i.id, i])),
      measuredDoughG: "",
      standardCookieWeightG: "",
    });
    expect(estimate.estimatedDoughG.toString()).toBe("300");
    expect(estimate.lines[1]?.lineCost).toBeNull();
    expect(shown(estimate)).toMatchObject({
      "Cost per gram": "Rs. 0.30 (Rs. 300.00 / kg)",
      "Cost per cookie": "—",
    });
  });
});
