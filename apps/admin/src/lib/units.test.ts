import { describe, expect, it } from "vitest";
import { Decimal } from "@haru/domain/decimal";
import {
  doughGrams,
  formatQty,
  formatUnitCost,
  inputMaxDp,
  isInputUnitFor,
  toBaseQty,
} from "./units";

describe("toBaseQty", () => {
  it("converts kg to g and L to ml", () => {
    expect(toBaseQty(new Decimal("1.5"), "kg").toString()).toBe("1500");
    expect(toBaseQty(new Decimal("2"), "l").toString()).toBe("2000");
    expect(toBaseQty(new Decimal("0.0005"), "kg").toString()).toBe("0.5");
  });

  it("leaves base units unchanged", () => {
    expect(toBaseQty(new Decimal("250"), "g").toString()).toBe("250");
    expect(toBaseQty(new Decimal("250"), "ml").toString()).toBe("250");
    expect(toBaseQty(new Decimal("12"), "piece").toString()).toBe("12");
  });

  it("allows 3 more decimal places for kg and L, so the base value still fits 4 dp", () => {
    expect(inputMaxDp("kg")).toBe(7);
    expect(inputMaxDp("l")).toBe(7);
    expect(inputMaxDp("g")).toBe(4);
    expect(inputMaxDp("piece")).toBe(4);
  });
});

describe("isInputUnitFor", () => {
  it("only offers units that convert to the base unit", () => {
    expect(isInputUnitFor("G", "kg")).toBe(true);
    expect(isInputUnitFor("G", "ml")).toBe(false);
    expect(isInputUnitFor("ML", "l")).toBe(true);
    expect(isInputUnitFor("PIECE", "piece")).toBe(true);
    expect(isInputUnitFor("PIECE", "g")).toBe(false);
  });
});

describe("formatQty", () => {
  it("shows g and ml to 1 dp in editing views", () => {
    expect(formatQty(new Decimal("1500"), "G")).toBe("1,500.0 g");
    expect(formatQty("12.25", "ML")).toBe("12.3 ml");
  });

  it("shows kg and L from 1000 in summary views", () => {
    expect(formatQty("1500", "G", { summary: true })).toBe("1.5 kg");
    expect(formatQty("1000", "ML", { summary: true })).toBe("1 L");
    expect(formatQty("999.95", "G", { summary: true })).toBe("1,000.0 g");
    expect(formatQty("2345.6789", "G", { summary: true })).toBe("2.346 kg");
  });

  it("shows pieces to at most 2 dp", () => {
    expect(formatQty("1.4", "PIECE")).toBe("1.4 pcs");
    expect(formatQty("2", "PIECE")).toBe("2 pcs");
    expect(formatQty("1", "PIECE")).toBe("1 pc");
    expect(formatQty("1.333", "PIECE")).toBe("1.33 pcs");
    expect(formatQty("1200", "PIECE", { summary: true })).toBe("1,200 pcs");
  });
});

describe("doughGrams", () => {
  it("is qty × grams per unit", () => {
    expect(doughGrams(new Decimal("2"), "50").toString()).toBe("100");
    expect(doughGrams(new Decimal("50"), new Decimal("1.03")).toString()).toBe("51.5");
  });
});

describe("formatUnitCost", () => {
  it("shows g and ml costs per kg and L, pieces per piece", () => {
    expect(formatUnitCost("2.13333333", "G")).toBe("Rs. 2,133.33 / kg");
    expect(formatUnitCost(new Decimal("0.45"), "ML")).toBe("Rs. 450.00 / L");
    expect(formatUnitCost("60", "PIECE")).toBe("Rs. 60.00 / pc");
  });
});
