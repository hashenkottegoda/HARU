// QA M6: independent checks of the calculator's input schemas against ARCH §4.1, §4.8, §4.10,
// §9 (every input validated on the server, decimals by regex and range, unknown keys stripped).
import { describe, expect, it } from "vitest";
import {
  calculationFiltersSchema,
  calculatorInputSchema,
  calculatorParamsSchema,
  expectedOvenMinutesField,
  saveCalculationSchema,
} from "./schemas";

const KEY = "0192f0c4-8a6e-7b3d-9c1e-2f4a5b6c7d8e";
const VERSION = "0192f0c4-8a6e-7b3d-9c1e-2f4a5b6c7d8f";

describe("calculatorInputSchema: cookies", () => {
  it.each([
    "1e5",
    "NaN",
    "Infinity",
    "-1",
    "0",
    "1.5",
    "12.0",
    "0x10",
    "",
    "  ",
    "100001",
    "1 2",
    "١٢",
  ])("rejects %j", (cookies) => {
    expect(calculatorInputSchema.safeParse({ cookies, cookieWeightG: "50" }).success).toBe(false);
  });

  it.each([
    ["1", 1],
    [" 12 ", 12],
    ["000012", 12],
    ["100000", 100_000],
  ])("accepts %j as %d", (cookies, expected) => {
    const parsed = calculatorInputSchema.parse({ cookies, cookieWeightG: "50" });
    expect(parsed.cookies).toBe(expected);
  });
});

describe("calculatorInputSchema: weight per cookie", () => {
  it.each([
    "1e2",
    "NaN",
    "Infinity",
    "-5",
    "0",
    "0.0000",
    "0.00001", // 5 dp
    "10000.0001", // above 10 kg
    "70,5",
    "70g",
    "",
    ".",
  ])("rejects %j", (cookieWeightG) => {
    expect(calculatorInputSchema.safeParse({ cookies: "12", cookieWeightG }).success).toBe(false);
  });

  it.each([
    ["70", "70.0000"],
    [" 70.5 ", "70.5000"],
    ["0.0001", "0.0001"],
    ["10000", "10000.0000"],
  ])("accepts %j and keeps it exact as %j", (cookieWeightG, expected) => {
    expect(calculatorInputSchema.parse({ cookies: "12", cookieWeightG }).cookieWeightG).toBe(
      expected,
    );
  });

  it("never turns the weight into a JS number", () => {
    const parsed = calculatorInputSchema.parse({ cookies: "1", cookieWeightG: "0.1234" });
    expect(typeof parsed.cookieWeightG).toBe("string");
  });
});

describe("expectedOvenMinutesField", () => {
  it.each(["-1", "1441", "1.5", "1e2", "NaN", "abc", "10000"])("rejects %j", (value) => {
    expect(expectedOvenMinutesField.safeParse(value).success).toBe(false);
  });

  it.each([
    [undefined, null],
    ["", null],
    ["   ", null],
    ["0", 0],
    ["45", 45],
    [" 1440 ", 1440],
  ])("reads %j as %j", (value, expected) => {
    expect(expectedOvenMinutesField.parse(value)).toBe(expected);
  });
});

describe("saveCalculationSchema", () => {
  const base = {
    idempotencyKey: KEY,
    recipeVersionId: VERSION,
    cookies: "12",
    cookieWeightG: "70",
  };

  it("drops client totals and anything else that isn't an input", () => {
    const parsed = saveCalculationSchema.parse({
      ...base,
      ingredientCost: "0.01",
      costPerCookie: "0",
      totalDoughG: "1",
      factor: "99",
      lines: [{ lineCost: "0" }],
      createdById: "someone-else",
      archivedAt: new Date().toISOString(),
      id: VERSION,
    });
    expect(Object.keys(parsed).sort()).toEqual(
      [
        "cookieWeightG",
        "cookies",
        "expectedOvenMinutes",
        "idempotencyKey",
        "name",
        "recipeVersionId",
      ].sort(),
    );
  });

  it("requires a UUID form key and version", () => {
    for (const overrides of [
      { idempotencyKey: "" },
      { idempotencyKey: "not-a-uuid" },
      { recipeVersionId: "1" },
      { recipeVersionId: undefined },
    ]) {
      expect(saveCalculationSchema.safeParse({ ...base, ...overrides }).success).toBe(false);
    }
  });

  it("normalises the name, treats blank as none and caps it at 100 characters", () => {
    expect(saveCalculationSchema.parse({ ...base, name: "   " }).name).toBeNull();
    expect(saveCalculationSchema.parse({ ...base, name: "\tSat\n\n market " }).name).toBe(
      "Sat market",
    );
    expect(saveCalculationSchema.parse({ ...base, name: "x".repeat(100) }).name).toHaveLength(100);
    expect(saveCalculationSchema.safeParse({ ...base, name: "x".repeat(101) }).success).toBe(false);
  });

  it("rejects non-string inputs instead of coercing them", () => {
    for (const overrides of [{ cookies: 12 }, { cookieWeightG: 70 }, { expectedOvenMinutes: 45 }]) {
      expect(saveCalculationSchema.safeParse({ ...base, ...overrides }).success).toBe(false);
    }
  });
});

describe("calculatorParamsSchema (URL)", () => {
  it("falls back to defaults for malformed, repeated or oversized values instead of throwing", () => {
    const parsed = calculatorParamsSchema.parse({
      type: "../../etc/passwd",
      version: ["a", "b"],
      cookies: "1".repeat(21),
      weight: ["70", "80"],
      oven: { evil: true },
      costs: "yes",
    });
    expect(parsed).toEqual({
      type: undefined,
      version: undefined,
      cookies: undefined,
      weight: undefined,
      oven: undefined,
      costs: false,
    });
  });

  it("keeps valid values as text for the page to validate", () => {
    expect(
      calculatorParamsSchema.parse({
        type: KEY,
        version: VERSION,
        cookies: "12",
        weight: "70",
        oven: "45",
        costs: "1",
      }),
    ).toEqual({
      type: KEY,
      version: VERSION,
      cookies: "12",
      weight: "70",
      oven: "45",
      costs: true,
    });
  });

  it("reads the saved list filter strictly", () => {
    expect(calculationFiltersSchema.parse({ archived: "1" }).archived).toBe(true);
    expect(calculationFiltersSchema.parse({ archived: "true" }).archived).toBe(false);
    expect(calculationFiltersSchema.parse({ archived: ["1", "1"] }).archived).toBe(false);
  });
});
