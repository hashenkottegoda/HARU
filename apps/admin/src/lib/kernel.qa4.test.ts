// QA (M2) independent checks of the decimal, money and unit kernel (ARCHITECTURE §4.1–4.2, §9).
import { describe, expect, it } from "vitest";
import { Decimal, parseDecimal, roundTo, toDbString } from "@haru/domain/decimal";
import { formatFactor, formatLKR, roundMoney } from "@haru/domain/money";
import { doughGrams, formatQty, formatUnitCost, inputMaxDp, toBaseQty } from "./units";

describe("qa4: parseDecimal rejects anything that isn't a plain decimal", () => {
  it.each([
    "1e5",
    "1E5",
    "NaN",
    "Infinity",
    "-Infinity",
    "0x10",
    "0b1",
    "1,000",
    "1 000",
    ".5",
    "5.",
    "+1",
    "--1",
    "1.2.3",
    "",
    " ",
    "١٢٣", // Arabic-Indic digits
    "１２", // full-width digits
    "1_000",
    "Rs. 100",
  ])("rejects %j", (value) => {
    expect(parseDecimal(value)).toBeNull();
    expect(parseDecimal(value, { allowNegative: true, maxDp: 10 })).toBeNull();
  });

  it("rejects negatives where non-negative (-0.1), allows them only when asked", () => {
    expect(parseDecimal("-0.1")).toBeNull();
    expect(parseDecimal("-0.1", { allowNegative: true })?.toFixed()).toBe("-0.1");
  });

  it("rejects more than 4 dp by default and more than maxDp when set", () => {
    expect(parseDecimal("1.23456")).toBeNull();
    expect(parseDecimal("1.2345")?.toFixed()).toBe("1.2345");
    expect(parseDecimal("1.234", { maxDp: 2 })).toBeNull();
    // Trailing zeros still count as decimal places typed.
    expect(parseDecimal("1.00000")).toBeNull();
  });

  it("keeps exact values (no float drift) and trims surrounding spaces", () => {
    expect(parseDecimal(" 0.1 ")?.plus("0.2").toFixed()).toBe("0.3");
    expect(parseDecimal("9999999999.9999")?.toFixed(4)).toBe("9999999999.9999");
  });

  it("positive rejects 0 and -0; min/max bounds are inclusive", () => {
    expect(parseDecimal("0", { positive: true })).toBeNull();
    expect(parseDecimal("0.0000", { positive: true })).toBeNull();
    expect(parseDecimal("100", { max: "100" })?.toFixed()).toBe("100");
    expect(parseDecimal("100.0001", { max: "100" })).toBeNull();
  });
});

describe("qa4: rounding is half-up, at persist time only", () => {
  it.each([
    ["2.133333335", 8, "2.13333334"],
    ["2.133333325", 8, "2.13333333"],
    ["1.00005", 4, "1.0001"],
    ["1.00004999", 4, "1.0000"],
    ["0.5", 0, "1"],
    ["2.5", 0, "3"],
  ])("toDbString(%s, %i) = %s", (value, scale, expected) => {
    expect(toDbString(new Decimal(value), scale)).toBe(expected);
    expect(roundTo(new Decimal(value), scale).toFixed(scale)).toBe(expected);
  });

  it("roundMoney rounds to 4 dp half-up", () => {
    expect(roundMoney(new Decimal("1516.666669")).toFixed()).toBe("1516.6667");
    expect(roundMoney(new Decimal("0.00005")).toFixed()).toBe("0.0001");
  });
});

describe("qa4: formatLKR (2 dp, half-up, en-LK grouping)", () => {
  it.each([
    ["0", "Rs. 0.00"],
    ["0.004", "Rs. 0.00"],
    ["0.005", "Rs. 0.01"],
    ["0.015", "Rs. 0.02"], // a binary float would give 0.01
    ["1.005", "Rs. 1.01"], // a binary float would give 1.00
    ["999.995", "Rs. 1,000.00"],
    ["1234567.895", "Rs. 1,234,567.90"],
    ["9999999999.9999", "Rs. 10,000,000,000.00"],
    ["-12", "-Rs. 12.00"],
    ["-0.004", "Rs. 0.00"],
  ])("formatLKR(%s) = %s", (value, expected) => {
    expect(formatLKR(value)).toBe(expected);
  });

  it("formatFactor shows 4 dp half-up", () => {
    expect(formatFactor("1.4")).toBe("1.4000");
    expect(formatFactor("1.33335")).toBe("1.3334");
  });
});

describe("qa4: units (kg → g, L → ml, dough weight)", () => {
  it("converts exactly, with no float error", () => {
    expect(toBaseQty(new Decimal("1.1"), "kg").toFixed()).toBe("1100");
    expect(toBaseQty(new Decimal("0.0035"), "kg").toFixed()).toBe("3.5");
    expect(toBaseQty(new Decimal("1.2345678"), "kg").toFixed()).toBe("1234.5678");
    expect(toBaseQty(new Decimal("0.001"), "l").toFixed()).toBe("1");
    expect(toBaseQty(new Decimal("2.5"), "ml").toFixed()).toBe("2.5");
    expect(toBaseQty(new Decimal("12"), "piece").toFixed()).toBe("12");
  });

  it("allows 7 dp for kg/L and 4 dp otherwise", () => {
    expect([inputMaxDp("kg"), inputMaxDp("l"), inputMaxDp("g"), inputMaxDp("ml")]).toEqual([
      7, 7, 4, 4,
    ]);
  });

  it("dough grams: 2 eggs × 50 g = 100 g; 50 ml milk × 1.03 = 51.5 g", () => {
    expect(doughGrams(new Decimal("2"), "50").toFixed()).toBe("100");
    expect(doughGrams(new Decimal("50"), "1.03").toFixed()).toBe("51.5");
  });

  it("formats quantities and unit costs", () => {
    expect(formatQty("1.4", "PIECE")).toBe("1.4 pcs");
    expect(formatQty("1", "PIECE")).toBe("1 pc");
    expect(formatQty("1500", "G", { summary: true })).toBe("1.5 kg");
    expect(formatQty("1500", "G")).toBe("1,500.0 g");
    expect(formatQty("2000", "ML", { summary: true })).toBe("2 L");
    expect(formatUnitCost("2.13333333", "G")).toBe("Rs. 2,133.33 / kg");
    expect(formatUnitCost("60", "PIECE")).toBe("Rs. 60.00 / pc");
  });
});
