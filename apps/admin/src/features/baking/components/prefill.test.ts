import { describe, expect, it } from "vitest";
import type { EditorVersion } from "../queries";
import { prefillFromCalculation } from "./prefill";

const version = (id: string, overrides: Partial<EditorVersion> = {}): EditorVersion => ({
  id,
  recipeId: "plan",
  recipeName: "Plan Example",
  versionNumber: 1,
  isCurrent: false,
  archived: false,
  baseDoughG: "600",
  standardCookieWeightG: "50",
  expectedYield: 12,
  lines: [],
  ...overrides,
});

const calculation = {
  recipeId: "plan",
  recipeVersionId: "v1",
  cookies: 24,
  cookieWeightG: "70",
  expectedOvenMinutes: 90,
};

describe("prefillFromCalculation", () => {
  it("takes the calculation's version, cookies, weight and oven time (G-02 sizes)", () => {
    expect(
      prefillFromCalculation(calculation, [version("v1"), version("v2", { isCurrent: true })]),
    ).toEqual({
      item: { recipeVersionId: "v1", cookieWeightG: "70", cookiesProduced: "24", wasteCount: "0" },
      ovenHours: "1",
      ovenMinutes: "30",
      versionChanged: false,
    });
  });

  it("leaves the oven empty without an expected oven time", () => {
    const result = prefillFromCalculation({ ...calculation, expectedOvenMinutes: null }, [
      version("v1"),
    ]);
    expect(result).toMatchObject({ ovenHours: "", ovenMinutes: "" });
    expect(
      prefillFromCalculation({ ...calculation, expectedOvenMinutes: 45 }, [version("v1")]),
    ).toMatchObject({
      ovenHours: "0",
      ovenMinutes: "45",
    });
  });

  it("falls back to the current version when the calculation's one is archived", () => {
    const result = prefillFromCalculation(calculation, [
      version("v1", { archived: true }),
      version("v2", { isCurrent: true }),
      version("x", { recipeId: "other", isCurrent: true }),
    ]);
    expect(result).toMatchObject({ item: { recipeVersionId: "v2" }, versionChanged: true });
  });

  it("gives nothing when the cookie type is archived", () => {
    expect(
      prefillFromCalculation(calculation, [version("x", { recipeId: "other", isCurrent: true })]),
    ).toBeNull();
  });
});
