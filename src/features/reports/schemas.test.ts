import { describe, expect, it } from "vitest";
import { priceHistoryFiltersSchema, reportRangeSchema } from "./schemas";
import { formatPercent, formatSignedCount, formatSignedLKR } from "./components/format";

describe("reportRangeSchema", () => {
  it("keeps a valid inclusive range and falls back to all time for bad days", () => {
    expect(reportRangeSchema.parse({ from: "2026-10-01", to: "2026-10-31" })).toEqual({
      from: "2026-10-01",
      to: "2026-10-31",
    });
    expect(reportRangeSchema.parse({ from: "2026-02-30", to: ["x"] })).toEqual({
      from: undefined,
      to: undefined,
    });
    expect(reportRangeSchema.parse({})).toEqual({ from: undefined, to: undefined });
  });

  it("reads a backwards range the right way round", () => {
    expect(reportRangeSchema.parse({ from: "2026-10-31", to: "2026-10-01" })).toEqual({
      from: "2026-10-01",
      to: "2026-10-31",
    });
  });
});

describe("priceHistoryFiltersSchema", () => {
  it("takes an ingredient id and ignores anything else", () => {
    const id = "0199f0a0-0000-7000-8000-000000000001";
    expect(priceHistoryFiltersSchema.parse({ ingredient: id, to: "2026-10-01" })).toEqual({
      from: undefined,
      to: "2026-10-01",
      ingredient: id,
    });
    expect(priceHistoryFiltersSchema.parse({ ingredient: "../x" }).ingredient).toBeUndefined();
  });
});

describe("report formats", () => {
  it("signs differences, never showing +0", () => {
    expect(formatSignedLKR("27.5")).toBe("+Rs. 27.50");
    expect(formatSignedLKR("-3")).toBe("-Rs. 3.00");
    expect(formatSignedLKR("0.004")).toBe("Rs. 0.00");
    expect(formatSignedCount("1.25")).toBe("+1.3");
    expect(formatSignedCount("-0.04")).toBe("0.0");
    expect(formatSignedCount("0")).toBe("0.0");
  });

  it("shows percentages to 1 dp, signed on request", () => {
    expect(formatPercent("12.5")).toBe("12.5 %");
    expect(formatPercent("122.2222", { signed: true })).toBe("+122.2 %");
    expect(formatPercent("-4.66", { signed: true })).toBe("-4.7 %");
    expect(formatPercent("0.01", { signed: true })).toBe("0.0 %");
    expect(formatPercent(null)).toBe("—");
  });
});
