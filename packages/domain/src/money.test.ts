import { describe, expect, it } from "vitest";
import { Decimal } from "./decimal";
import { formatFactor, formatGrouped, formatLKR, groupThousands, roundMoney } from "./money";

// G-14: the LKR display golden examples (Rs. with thousands separators, 2 dp half-up).
const G14 = [
  { input: "1234.5", expected: "Rs. 1,234.50" },
  { input: "0.005", expected: "Rs. 0.01" },
];

describe("formatLKR", () => {
  it.each(G14)("G-14: formatLKR($input) is $expected", ({ input, expected }) => {
    expect(formatLKR(new Decimal(input))).toBe(expected);
    expect(formatLKR(input)).toBe(expected);
  });

  it.each([
    ["0", "Rs. 0.00"],
    ["1234567.891", "Rs. 1,234,567.89"],
    ["999.995", "Rs. 1,000.00"],
    ["-12", "-Rs. 12.00"],
    ["-0.004", "Rs. 0.00"],
    ["100", "Rs. 100.00"],
  ])("formatLKR(%j) is %j", (input, expected) => {
    expect(formatLKR(input)).toBe(expected);
  });
});

describe("helpers", () => {
  it("groups thousands", () => {
    expect(groupThousands("1")).toBe("1");
    expect(groupThousands("1000")).toBe("1,000");
    expect(groupThousands("123456789")).toBe("123,456,789");
  });

  it("formats grouped values with no decimals", () => {
    expect(formatGrouped(new Decimal("1234.5"), 0)).toBe("1,235");
    expect(formatGrouped(new Decimal("-1234.4"), 0)).toBe("-1,234");
  });

  it("rounds money to 4 dp half-up", () => {
    expect(roundMoney(new Decimal("1.23455")).toString()).toBe("1.2346");
  });

  it("formats factors to 4 dp", () => {
    expect(formatFactor(new Decimal("1.4"))).toBe("1.4000");
    expect(formatFactor("0.33335")).toBe("0.3334");
  });
});
