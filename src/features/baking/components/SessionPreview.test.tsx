// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { EditorVersion } from "../queries";
import { SessionPreview } from "./SessionPreview";

const V1 = "0199f0a0-0000-7000-8000-000000000001";
const V2 = "0199f0a0-0000-7000-8000-000000000002";

// Flour Rs. 0.80/g, eggs Rs. 60. Plan: 550 g + 1 egg = 600 g; Large: 900 g flour.
const VERSIONS: EditorVersion[] = [
  {
    id: V1,
    recipeId: "plan",
    recipeName: "Plan Example",
    versionNumber: 1,
    isCurrent: true,
    archived: false,
    baseDoughG: "600",
    standardCookieWeightG: "50",
    expectedYield: 12,
    lines: [
      { ingredientId: "flour", name: "Flour", baseUnit: "G", qty: "550", unitCost: "0.8" },
      { ingredientId: "eggs", name: "Eggs", baseUnit: "PIECE", qty: "1", unitCost: "60" },
    ],
  },
  {
    id: V2,
    recipeId: "large",
    recipeName: "Large",
    versionNumber: 1,
    isCurrent: true,
    archived: false,
    baseDoughG: "900",
    standardCookieWeightG: "75",
    expectedYield: 12,
    lines: [{ ingredientId: "flour", name: "Flour", baseUnit: "G", qty: "900", unitCost: "0.8" }],
  },
];

function figure(label: string) {
  const term = screen.getAllByText(label, { selector: "dt" })[0];
  return term?.nextElementSibling?.textContent;
}

const twoTypes = [
  { recipeVersionId: V1, cookieWeightG: "50", cookiesProduced: "12", wasteCount: "0" },
  { recipeVersionId: V2, cookieWeightG: "75", cookiesProduced: "12", wasteCount: "2" },
];

describe("SessionPreview", () => {
  it("splits the oven by raw dough weight (G-07) and totals the session", () => {
    render(
      <SessionPreview
        versions={VERSIONS}
        stock={{ flour: "5000", eggs: "10" }}
        ovenRate="150"
        ovenHours="1"
        ovenMinutes="30"
        items={twoTypes}
      />,
    );
    expect(figure("Raw dough")).toBe("1,500.0 g");
    expect(figure("Cookies produced")).toBe("24");
    expect(figure("Saleable")).toBe("22");
    expect(figure("Ingredient cost")).toBe("Rs. 1,220.00");
    expect(figure("Oven cost")).toBe("Rs. 225.00");
    expect(figure("Total cost")).toBe("Rs. 1,445.00");
    expect(figure("Cost per cookie")).toBe("Rs. 60.21");
    expect(figure("Cost per saleable cookie")).toBe("Rs. 65.68");
    // Oven shares Rs. 90 and Rs. 135; Large: Rs. 855 / 12 = Rs. 71.25, / 10 saleable = Rs. 85.50.
    for (const text of ["Rs. 90.00", "Rs. 135.00", "Rs. 71.25", "Rs. 85.50"]) {
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    }
    expect(screen.queryByText(/Not enough stock/)).toBeNull();
  });

  it("warns about every short ingredient across items, without blocking", () => {
    render(
      <SessionPreview
        versions={VERSIONS}
        stock={{ flour: "1000" }}
        ovenRate="150"
        ovenHours="0"
        ovenMinutes="45"
        items={twoTypes}
      />,
    );
    expect(screen.getByText(/Not enough stock to confirm this session yet/)).toBeTruthy();
    // 550 + 900 = 1,450 g of flour against 1,000 g; 1 egg against none.
    expect(
      screen.getByText(/Flour: short by 450\.0 g \(needs 1,450\.0 g, in stock 1,000\.0 g\)/),
    ).toBeTruthy();
    expect(screen.getByText(/Eggs: short by 1 pc/)).toBeTruthy();
  });

  it("gives a single type all of the oven (G-09) and flags missing prices", () => {
    const unpriced: EditorVersion = {
      ...VERSIONS[0],
      lines: [{ ingredientId: "sugar", name: "Sugar", baseUnit: "G", qty: "600", unitCost: null }],
    } as EditorVersion;
    render(
      <SessionPreview
        versions={[unpriced]}
        stock={{ sugar: "5000" }}
        ovenRate="150"
        ovenHours="0"
        ovenMinutes="45"
        items={[{ recipeVersionId: V1, cookieWeightG: "70", cookiesProduced: "12" }]}
      />,
    );
    expect(figure("Oven cost")).toBe("Rs. 112.50");
    expect(
      screen.getByText("Some ingredients have no price, so the costs leave them out."),
    ).toBeTruthy();
  });

  it("waits for valid inputs", () => {
    for (const [items, minutes] of [
      [[{ ...twoTypes[0], recipeVersionId: "" }], "30"],
      [[{ ...twoTypes[0], cookiesProduced: "12", wasteCount: "13" }], "30"],
      [twoTypes, "60"],
      [[], "30"],
    ] as const) {
      const { unmount } = render(
        <SessionPreview
          versions={VERSIONS}
          stock={{}}
          ovenRate="150"
          ovenHours="1"
          ovenMinutes={minutes}
          items={items as typeof twoTypes}
        />,
      );
      expect(screen.getByText(/to see the estimate/)).toBeTruthy();
      unmount();
    }
  });
});
