// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { SheetData } from "../queries";
import { PrintSheet, sheetText } from "./PrintSheet";

vi.mock("next/image", () => ({
  default: (props: { alt: string }) => <span role="img" aria-label={props.alt || undefined} />,
}));

// G-02/G-03: 12 × 70 g, 1.4 eggs costed as 2.
const FLOUR: SheetData["lines"][number] = {
  ingredientId: "f",
  name: "Flour",
  unit: "G",
  displayQty: "770",
  costQty: "770",
  unitCost: "0.3",
  lineCost: "231",
};
const SHEET: SheetData = {
  title: "Saturday market",
  recipeName: "Plan Example",
  versionNumber: 2,
  cookies: 12,
  cookieWeightG: "70",
  totalDoughG: "840",
  lines: [
    {
      ingredientId: "f",
      name: "Flour",
      unit: "G",
      displayQty: "770",
      costQty: "770",
      unitCost: "0.3",
      lineCost: "231",
    },
    {
      ingredientId: "e",
      name: "Eggs",
      unit: "PIECE",
      displayQty: "1.4",
      costQty: "2",
      unitCost: "60",
      lineCost: "120",
    },
  ],
  ingredientCost: "351",
  expectedOvenMinutes: null,
  ovenCost: null,
  costPerCookie: "29.25",
  complete: true,
  savedAt: null,
};

describe("sheetText", () => {
  it("is the sheet as plain text, with costs only when asked", () => {
    expect(sheetText(SHEET, false)).toBe(
      [
        "HARU Cookies: Saturday market",
        "Plan Example, version 2",
        "12 cookies × 70.0 g = 840.0 g dough",
        "",
        "Flour: 770.0 g",
        "Eggs: 1.4 pcs (use 2 pcs)",
      ].join("\n"),
    );
    expect(sheetText({ ...SHEET, expectedOvenMinutes: 45, ovenCost: "112.5" }, true)).toMatch(
      /Ingredient cost: Rs\. 351\.00\nOven \(45 min\): Rs\. 112\.50\nCost per cookie/,
    );
    expect(sheetText(SHEET, true)).toMatch(
      /\n\nIngredient cost: Rs\. 351\.00\nCost per cookie: Rs\. 29\.25$/,
    );
  });
});

describe("PrintSheet", () => {
  it("leaves the costs out by default", () => {
    render(<PrintSheet sheet={SHEET} showCosts={false} />);
    expect(screen.getByRole("heading", { level: 1, name: "Saturday market" })).toBeTruthy();
    expect(screen.getByText("use 2 pcs")).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "Cost" })).toBeNull();
    expect(screen.queryByText("Rs. 351.00")).toBeNull();
  });

  it("shows the cost column and totals when asked, and warns about missing prices", () => {
    render(
      <PrintSheet
        sheet={{ ...SHEET, complete: false, lines: [{ ...FLOUR, lineCost: null }] }}
        showCosts
      />,
    );
    expect(screen.getByRole("columnheader", { name: "Cost" })).toBeTruthy();
    expect(screen.getByText("No price")).toBeTruthy();
    expect(screen.getByText("Rs. 351.00")).toBeTruthy();
    expect(screen.getByText(/Some ingredients have no price/)).toBeTruthy();
  });
});
