import { describe, expect, it } from "vitest";
import { ovenRateSchema, toInputRate, toStoredRate } from "./schemas";

const parse = (ovenRate: unknown) => ovenRateSchema.safeParse({ ovenRate });

describe("ovenRateSchema (M1: > 0, ≤ 100000, 2 dp)", () => {
  it.each(["150", "150.5", "150.50", "0.01", "100000", "100000.00", " 175.25 "])(
    "accepts %j",
    (value) => {
      expect(parse(value).success).toBe(true);
    },
  );

  it.each([
    ["zero", "0"],
    ["zero with decimals", "0.00"],
    ["negative", "-1"],
    ["above the maximum", "100000.01"],
    ["far above the maximum", "999999"],
    ["three decimals", "150.555"],
    ["exponent notation", "1e5"],
    ["NaN", "NaN"],
    ["Infinity", "Infinity"],
    ["a thousands separator", "1,500"],
    ["a currency prefix", "Rs. 150"],
    ["a trailing dot", "150."],
    ["empty", ""],
    ["a number instead of a string", 150],
  ])("rejects %s", (_label, value) => {
    expect(parse(value).success).toBe(false);
  });

  it("trims the value", () => {
    expect(parse(" 150 ").data).toEqual({ ovenRate: "150" });
  });
});

describe("rate string conversions", () => {
  it.each([
    ["150", "150.0000"],
    ["150.5", "150.5000"],
    ["0.01", "0.0100"],
    ["007.25", "7.2500"],
  ])("stores %s as %s", (input, stored) => {
    expect(toStoredRate(input)).toBe(stored);
  });

  it.each([
    ["150.0000", "150.00"],
    ["150.5000", "150.50"],
    ["0.0100", "0.01"],
  ])("shows %s as %s", (stored, shown) => {
    expect(toInputRate(stored)).toBe(shown);
  });
});
