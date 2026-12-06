import { describe, expect, it } from "vitest";
import { Decimal, parseDecimal, roundTo, toDbString, toDecimal } from "./decimal";

describe("Decimal", () => {
  it("uses 40 significant digits and half-up rounding (ARCH §4.1)", () => {
    expect(Decimal.precision).toBe(40);
    expect(Decimal.rounding).toBe(Decimal.ROUND_HALF_UP);
    expect(new Decimal(1).div(3).toString()).toBe("0.3333333333333333333333333333333333333333");
  });

  it("adds 0.1 and 0.2 exactly", () => {
    expect(new Decimal("0.1").plus("0.2").toString()).toBe("0.3");
  });
});

describe("parseDecimal", () => {
  it.each([
    ["1500", "1500"],
    ["2.13", "2.13"],
    [" 12.5 ", "12.5"],
    ["0", "0"],
    ["0.0001", "0.0001"],
  ])("accepts %j", (input, expected) => {
    expect(parseDecimal(input)?.toString()).toBe(expected);
  });

  it.each([
    "1e5",
    "NaN",
    "Infinity",
    "-Infinity",
    "",
    " ",
    "1,000",
    "+1",
    ".5",
    "5.",
    "0x10",
    "1 000",
    "١٢",
  ])("rejects %j", (input) => {
    expect(parseDecimal(input)).toBeNull();
  });

  it("rejects negatives unless allowed", () => {
    expect(parseDecimal("-0.1")).toBeNull();
    expect(parseDecimal("-0.1", { allowNegative: true })?.toString()).toBe("-0.1");
  });

  it("treats -0 as zero when negatives are allowed", () => {
    expect(parseDecimal("-0", { allowNegative: true })?.isNegative()).toBe(false);
  });

  it("rejects more decimal places than allowed", () => {
    expect(parseDecimal("1.12345")).toBeNull();
    expect(parseDecimal("1.1234")?.toString()).toBe("1.1234");
    expect(parseDecimal("1.123", { maxDp: 2 })).toBeNull();
    expect(parseDecimal("1", { maxDp: 0 })?.toString()).toBe("1");
    expect(parseDecimal("1.0", { maxDp: 0 })).toBeNull();
  });

  it("applies bounds and positivity", () => {
    expect(parseDecimal("0", { positive: true })).toBeNull();
    expect(parseDecimal("0.0001", { positive: true })?.toString()).toBe("0.0001");
    expect(parseDecimal("5", { min: "10" })).toBeNull();
    expect(parseDecimal("10", { min: "10", max: "10" })?.toString()).toBe("10");
    expect(parseDecimal("10.0001", { max: "10" })).toBeNull();
  });

  it("rejects absurdly long numbers", () => {
    expect(parseDecimal("1".repeat(29))).toBeNull();
    expect(parseDecimal("1".repeat(28))?.toFixed()).toBe("1".repeat(28));
  });
});

describe("toDbString and roundTo", () => {
  it("round half-up to the column scale", () => {
    expect(toDbString(new Decimal("2.133333333333"), 8)).toBe("2.13333333");
    expect(toDbString(new Decimal("0.00005"), 4)).toBe("0.0001");
    expect(toDbString(new Decimal("-0.00005"), 4)).toBe("-0.0001");
    expect(toDbString(new Decimal("1500"), 4)).toBe("1500.0000");
    expect(roundTo(new Decimal("639.999999"), 4).toString()).toBe("640");
  });

  it("toDecimal reads database strings and Decimals", () => {
    expect(toDecimal("1500.0000").eq(1500)).toBe(true);
    const value = new Decimal("2.5");
    expect(toDecimal(value).eq(value)).toBe(true);
  });
});
