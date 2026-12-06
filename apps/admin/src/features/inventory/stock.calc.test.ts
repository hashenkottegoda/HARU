import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { G04, G05, G12, G13, G15 } from "../../../tests/helpers/golden";
import { Decimal } from "@haru/domain/decimal";
import { formatLKR } from "@haru/domain/money";
import {
  applyIncoming,
  applyOutgoing,
  applyOutgoingAtCost,
  estimateUnitCost,
  isLowStock,
  purchaseTotals,
  stockValue,
  type StockState,
} from "./stock.calc";

const d = (value: string) => new Decimal(value);
const state = (stockQty: string, avgUnitCost: string | null): StockState => ({
  stockQty: d(stockQty),
  avgUnitCost: avgUnitCost === null ? null : d(avgUnitCost),
});

function buy(
  before: StockState,
  purchase: { packs: number; packSize: string; pricePerPack: string },
) {
  const totals = purchaseTotals({
    packs: purchase.packs,
    packSize: d(purchase.packSize),
    pricePerPack: d(purchase.pricePerPack),
  });
  return { totals, change: applyIncoming(before, { qty: totals.qty, totalCost: totals.total }) };
}

describe("golden examples", () => {
  it("G-04: a purchase blends into the weighted-average cost", () => {
    const { totals, change } = buy(
      state(G04.before.stockQty, G04.before.avgUnitCost),
      G04.purchase,
    );
    expect(change.stockAfter.eq(G04.stockAfter)).toBe(true);
    expect(formatLKR(totals.total)).toBe(G04.purchaseTotal);
    expect(change.avgUnitCostAfter.toFixed(8)).toBe(G04.wacAfter);
    const value = stockValue({ stockQty: change.stockAfter, avgUnitCost: change.avgUnitCostAfter });
    expect(formatLKR(value)).toBe(G04.value);
  });

  it("G-05: consumption is costed at the WAC and leaves it unchanged", () => {
    const { change: bought } = buy(
      state(G04.before.stockQty, G04.before.avgUnitCost),
      G04.purchase,
    );
    const result = applyOutgoing(
      { stockQty: bought.stockAfter, avgUnitCost: bought.avgUnitCostAfter },
      d(G05.consumeQty),
    );
    if (!result.ok) throw new Error(result.code);
    expect(formatLKR(result.change.valueDelta.negated())).toBe(G05.cost);
    expect(result.change.avgUnitCostAfter.toFixed(8)).toBe(G05.wacAfter);
    expect(result.change.stockAfter.eq(G05.stockAfter)).toBe(true);
  });

  it("G-12: a purchase into zero stock ignores the stale WAC", () => {
    const { change } = buy(state(G12.before.stockQty, G12.before.avgUnitCost), G12.purchase);
    expect(change.avgUnitCostAfter.eq(G12.wacAfter)).toBe(true);
  });

  it("G-13: consuming more than the stock is refused", () => {
    const result = applyOutgoing(
      state(G13.before.stockQty, G13.before.avgUnitCost),
      d(G13.consumeQty),
    );
    expect(result).toEqual({ ok: false, code: G13.code });
  });

  it("G-15: with no WAC, the estimate is the cheapest latest price per unit", () => {
    const result = estimateUnitCost({
      avgUnitCost: null,
      options: G15.options.map((o) => ({ packSize: d(o.packSize), latestPrice: d(o.latestPrice) })),
    });
    expect(result.value?.eq(G15.value)).toBe(true);
    expect(result.source).toBe(G15.source);
  });
});

describe("applyIncoming", () => {
  it("sets the WAC to the unit cost when there is no WAC yet", () => {
    const change = applyIncoming(state("0", null), { qty: d("3"), totalCost: d("100") });
    expect(change.avgUnitCostAfter.toFixed(8)).toBe("33.33333333");
    expect(change.unitCost.toFixed(8)).toBe("33.33333333");
    expect(change.valueDelta.toFixed(4)).toBe("100.0000");
    expect(change.qtyDelta.toFixed(4)).toBe("3.0000");
  });

  it("uses the unit cost when stock is positive but the WAC is unknown", () => {
    const change = applyIncoming(state("10", null), { qty: d("10"), totalCost: d("20") });
    expect(change.avgUnitCostAfter.eq(2)).toBe(true);
    expect(change.stockAfter.eq(20)).toBe(true);
  });

  it("accepts free stock (cost 0)", () => {
    const change = applyIncoming(state("100", "2"), { qty: d("100"), totalCost: d("0") });
    expect(change.avgUnitCostAfter.eq(1)).toBe(true);
  });

  it("rejects a non-positive quantity or a negative cost", () => {
    expect(() => applyIncoming(state("0", null), { qty: d("0"), totalCost: d("1") })).toThrow(
      RangeError,
    );
    expect(() => applyIncoming(state("0", null), { qty: d("1"), totalCost: d("-1") })).toThrow(
      RangeError,
    );
  });

  it("property: the new WAC lies between the old WAC and the incoming unit cost", () => {
    const amount = (max: number) => fc.integer({ min: 1, max }).map((n) => new Decimal(n).div(100));
    fc.assert(
      fc.property(
        amount(10_000_000),
        amount(100_000),
        amount(10_000_000),
        amount(10_000_000),
        (stock, wac, qty, total) => {
          const change = applyIncoming(
            { stockQty: stock, avgUnitCost: wac },
            { qty, totalCost: total },
          );
          const unitCost = total.div(qty);
          const low = Decimal.min(wac, unitCost).toDecimalPlaces(8, Decimal.ROUND_DOWN);
          const high = Decimal.max(wac, unitCost).toDecimalPlaces(8, Decimal.ROUND_UP);
          expect(change.avgUnitCostAfter.gte(low) && change.avgUnitCostAfter.lte(high)).toBe(true);
        },
      ),
    );
  });
});

describe("applyOutgoing", () => {
  it("can take stock to exactly 0 and keeps the WAC (D-06)", () => {
    const result = applyOutgoing(state("50", "2.5"), d("50"));
    if (!result.ok) throw new Error(result.code);
    expect(result.change.stockAfter.isZero()).toBe(true);
    expect(result.change.avgUnitCostAfter.eq("2.5")).toBe(true);
    expect(result.change.valueDelta.eq("-125")).toBe(true);
    expect(result.change.qtyDelta.eq("-50")).toBe(true);
  });

  it("refuses stock with no cost basis", () => {
    expect(applyOutgoing(state("10", null), d("1"))).toEqual({ ok: false, code: "NO_COST_BASIS" });
  });

  it("refuses a zero or negative quantity", () => {
    expect(applyOutgoing(state("10", "1"), d("0"))).toEqual({ ok: false, code: "INVALID_QTY" });
    expect(applyOutgoing(state("10", "1"), d("-1"))).toEqual({ ok: false, code: "INVALID_QTY" });
  });
});

describe("applyOutgoingAtCost", () => {
  it("reverses the G-04 purchase back to the original stock and WAC", () => {
    const result = applyOutgoingAtCost(state(G04.stockAfter, G04.wacAfter), {
      qty: d("1000"),
      unitCost: d("2.2"),
    });
    if (!result.ok) throw new Error(result.code);
    expect(result.change.stockAfter.eq(500)).toBe(true);
    expect(result.change.avgUnitCostAfter.toFixed(8)).toBe("1.99999999");
    expect(result.change.valueDelta.eq(-2200)).toBe(true);
    expect(result.change.unitCost.eq("2.2")).toBe(true);
  });

  it("keeps the last WAC when stock reaches 0", () => {
    const result = applyOutgoingAtCost(state("1000", "2.2"), {
      qty: d("1000"),
      unitCost: d("2.2"),
    });
    if (!result.ok) throw new Error(result.code);
    expect(result.change.stockAfter.isZero()).toBe(true);
    expect(result.change.avgUnitCostAfter.eq("2.2")).toBe(true);
  });

  it("uses the outgoing cost as the last WAC when there was none", () => {
    const result = applyOutgoingAtCost(state("10", null), { qty: d("10"), unitCost: d("0") });
    if (!result.ok) throw new Error(result.code);
    expect(result.change.avgUnitCostAfter.isZero()).toBe(true);
  });

  it("refuses when stock is short, the qty is invalid, or the value would go below 0", () => {
    expect(applyOutgoingAtCost(state("10", "1"), { qty: d("11"), unitCost: d("1") })).toEqual({
      ok: false,
      code: "INSUFFICIENT_STOCK",
    });
    expect(applyOutgoingAtCost(state("10", "1"), { qty: d("0"), unitCost: d("1") })).toEqual({
      ok: false,
      code: "INVALID_QTY",
    });
    // 600 g left at Rs. 5 = Rs. 3,000; taking back 500 g bought at Rs. 10 would need Rs. 5,000.
    expect(applyOutgoingAtCost(state("600", "5"), { qty: d("500"), unitCost: d("10") })).toEqual({
      ok: false,
      code: "VALUE_BELOW_ZERO",
    });
  });

  it("treats a rounding-sized shortfall as zero value", () => {
    const result = applyOutgoingAtCost(state("3", "33.33333333"), {
      qty: d("2"),
      unitCost: d("50"),
    });
    if (!result.ok) throw new Error(result.code);
    expect(result.change.avgUnitCostAfter.isZero()).toBe(true);
  });
});

describe("stockValue", () => {
  it("is 0 when there is no WAC", () => {
    expect(stockValue(state("10", null)).isZero()).toBe(true);
    expect(stockValue(state("10", "1.5")).eq(15)).toBe(true);
  });
});

describe("estimateUnitCost", () => {
  it("prefers the WAC", () => {
    const result = estimateUnitCost({
      avgUnitCost: d("2"),
      options: [{ packSize: d("1"), latestPrice: d("1") }],
    });
    expect(result).toEqual({ value: d("2"), source: "WAC" });
  });

  it("skips options without a price and reports NONE when nothing is priced", () => {
    expect(estimateUnitCost({ avgUnitCost: null, options: [] })).toEqual({
      value: null,
      source: "NONE",
    });
    expect(
      estimateUnitCost({ avgUnitCost: null, options: [{ packSize: d("500"), latestPrice: null }] }),
    ).toEqual({ value: null, source: "NONE" });
    const priced = estimateUnitCost({
      avgUnitCost: null,
      options: [
        { packSize: d("500"), latestPrice: null },
        { packSize: d("0"), latestPrice: d("1") },
        { packSize: d("200"), latestPrice: d("500") },
        { packSize: d("100"), latestPrice: d("300") },
      ],
    });
    expect(priced.value?.eq("2.5")).toBe(true);
  });
});

describe("isLowStock", () => {
  it("is low at or below a positive threshold", () => {
    expect(isLowStock(d("100"), d("100"))).toBe(true);
    expect(isLowStock(d("99"), d("100"))).toBe(true);
    expect(isLowStock(d("101"), d("100"))).toBe(false);
  });

  it("is never low without a threshold", () => {
    expect(isLowStock(d("0"), d("0"))).toBe(false);
  });
});
