// QA (M2/M4) independent checks of stock.calc against ARCHITECTURE §4.3–4.6.
// Every expected number below was computed by hand from the §4 formulas, not from the code.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Decimal } from "@haru/domain/decimal";
import {
  applyIncoming,
  applyOutgoing,
  applyOutgoingAtCost,
  estimateUnitCost,
  isLowStock,
  purchaseTotals,
  stockValue,
  type StockChange,
  type StockState,
} from "./stock.calc";

const d = (value: string) => new Decimal(value);
const state = (stockQty: string, avgUnitCost: string | null): StockState => ({
  stockQty: d(stockQty),
  avgUnitCost: avgUnitCost === null ? null : d(avgUnitCost),
});
const next = (change: StockChange): StockState => ({
  stockQty: change.stockAfter,
  avgUnitCost: change.avgUnitCostAfter,
});
const fixed = (change: StockChange) => ({
  qtyDelta: change.qtyDelta.toFixed(4),
  unitCost: change.unitCost.toFixed(8),
  valueDelta: change.valueDelta.toFixed(4),
  stockAfter: change.stockAfter.toFixed(4),
  avgUnitCostAfter: change.avgUnitCostAfter.toFixed(8),
});

function ok<T>(result: { ok: true; change: T } | { ok: false; code: string }): T {
  if (!result.ok) throw new Error(result.code);
  return result.change;
}

describe("qa4: multi-step WAC for whole pieces (eggs), hand-computed", () => {
  it("opening 30 @ Rs 55 → buy 30 @ Rs 1,950 → waste 2 → reverse the purchase", () => {
    // Opening: 30 × 55 = 1,650. WAC 55.
    const opening = applyIncoming(state("0", null), { qty: d("30"), totalCost: d("1650") });
    expect(fixed(opening)).toEqual({
      qtyDelta: "30.0000",
      unitCost: "55.00000000",
      valueDelta: "1650.0000",
      stockAfter: "30.0000",
      avgUnitCostAfter: "55.00000000",
    });
    // Purchase 1 tray of 30 @ 1,950 (65 / pc): (1,650 + 1,950) / 60 = 60.
    const totals = purchaseTotals({ packs: 1, packSize: d("30"), pricePerPack: d("1950") });
    expect([totals.qty.toFixed(), totals.total.toFixed(), totals.unitCost.toFixed()]).toEqual([
      "30",
      "1950",
      "65",
    ]);
    const bought = applyIncoming(next(opening), { qty: totals.qty, totalCost: totals.total });
    expect(fixed(bought)).toMatchObject({
      unitCost: "65.00000000",
      stockAfter: "60.0000",
      avgUnitCostAfter: "60.00000000",
    });
    // Waste 2 at WAC 60: value −120, stock 58, WAC unchanged.
    const waste = ok(applyOutgoing(next(bought), d("2")));
    expect(fixed(waste)).toEqual({
      qtyDelta: "-2.0000",
      unitCost: "60.00000000",
      valueDelta: "-120.0000",
      stockAfter: "58.0000",
      avgUnitCostAfter: "60.00000000",
    });
    // Reverse the purchase at 65: value 58 × 60 − 1,950 = 1,530 over 28 pcs = 54.642857142…
    const reversal = ok(applyOutgoingAtCost(next(waste), { qty: d("30"), unitCost: d("65") }));
    expect(fixed(reversal)).toEqual({
      qtyDelta: "-30.0000",
      unitCost: "65.00000000",
      valueDelta: "-1950.0000",
      stockAfter: "28.0000",
      avgUnitCostAfter: "54.64285714",
    });
  });
});

describe("qa4: WAC uses the stored (8 dp) WAC, then rounds once per movement", () => {
  it("1,000 g @ 2 → +500 g for 1,250 → consume 700 → +200 g for 600", () => {
    const a = applyIncoming(state("0", null), { qty: d("1000"), totalCost: d("2000") });
    // (2,000 + 1,250) / 1,500 = 2.1666… → 2.16666667
    const b = applyIncoming(next(a), { qty: d("500"), totalCost: d("1250") });
    expect(b.avgUnitCostAfter.toFixed(8)).toBe("2.16666667");
    // 700 × 2.16666667 = 1,516.666669 → 1,516.6667
    const c = ok(applyOutgoing(next(b), d("700")));
    expect([c.valueDelta.toFixed(4), c.stockAfter.toFixed(4)]).toEqual(["-1516.6667", "800.0000"]);
    // (800 × 2.16666667 + 600) / 1,000 = 2,333.333336 / 1,000 = 2.333333336 → 2.33333334
    const e = applyIncoming(next(c), { qty: d("200"), totalCost: d("600") });
    expect(e.avgUnitCostAfter.toFixed(8)).toBe("2.33333334");
  });

  it("free stock into priced stock halves the WAC: 100 @ 2 + 100 free → 1.00", () => {
    const change = applyIncoming(state("100", "2"), { qty: d("100"), totalCost: d("0") });
    expect(change.avgUnitCostAfter.toFixed(8)).toBe("1.00000000");
  });

  it("a stale WAC is ignored when stock is exactly 0.0000 (G-12 variant at Rs. 0.50/g)", () => {
    const change = applyIncoming(state("0.0000", "9.99"), { qty: d("10"), totalCost: d("5") });
    expect(change.avgUnitCostAfter.toFixed(8)).toBe("0.50000000");
  });
});

describe("qa4: each movement row must be self-consistent (stock_before + qty_delta = stock_after)", () => {
  // ARCH §5.2/§8.3: Σ qty_delta = stock_qty and stock_after is the running total. That only holds
  // if the stored qty_delta and the stored stock_after are rounded consistently.
  it("outgoing qty with more than 4 dp (scaled baking quantities): 100 − 33.33335", () => {
    const change = ok(applyOutgoing(state("100", "2"), d("33.33335")));
    expect(d("100").plus(change.qtyDelta).toFixed(4)).toBe(change.stockAfter.toFixed(4));
  });

  it("property: before + qtyDelta = stockAfter for outgoing qtys with a half at the 5th dp", () => {
    // Only exact ties (…5 at the 5th dp) break it, so the generator produces ties on purpose.
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 10_000_0000 }),
        fc.integer({ min: 0, max: 10_000_0000 }),
        (stockTenThousandths, qtyTenThousandths) => {
          const stock = new Decimal(stockTenThousandths).div(10_000);
          const qty = new Decimal(qtyTenThousandths).div(10_000).plus("0.00005");
          fc.pre(qty.lte(stock));
          const change = ok(applyOutgoing({ stockQty: stock, avgUnitCost: d("1") }, qty));
          expect(stock.plus(change.qtyDelta).toFixed(4)).toBe(change.stockAfter.toFixed(4));
        },
      ),
    );
  });

  it("property: before + qtyDelta = stockAfter for any incoming qty with ≤ 4 dp", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10_000_0000 }),
        fc.integer({ min: 1, max: 10_000_0000 }),
        (stockTenThousandths, qtyTenThousandths) => {
          const stock = new Decimal(stockTenThousandths).div(10_000);
          const qty = new Decimal(qtyTenThousandths).div(10_000);
          const change = applyIncoming(
            { stockQty: stock, avgUnitCost: d("1") },
            { qty, totalCost: qty },
          );
          expect(stock.plus(change.qtyDelta).toFixed(4)).toBe(change.stockAfter.toFixed(4));
        },
      ),
    );
  });

  it("stock never goes negative: taking out 0.00001 more than the stock is refused", () => {
    expect(applyOutgoing(state("10", "2"), d("10.00001"))).toMatchObject({
      ok: false,
      code: "INSUFFICIENT_STOCK",
    });
    expect(applyOutgoingAtCost(state("10", "2"), { qty: d("10.00001"), unitCost: d("2") })).toEqual(
      { ok: false, code: "INSUFFICIENT_STOCK" },
    );
  });
});

describe("qa4: estimates and helpers", () => {
  it("a WAC of 0 (free stock) is still a WAC, not 'no price'", () => {
    expect(
      estimateUnitCost({
        avgUnitCost: d("0"),
        options: [{ packSize: d("500"), latestPrice: d("900") }],
      }),
    ).toEqual({ value: d("0"), source: "WAC" });
  });

  it("G-15 with a third, cheaper-per-pack but dearer-per-gram option still picks 1.70/g", () => {
    // 200 g @ 400 = 2.00/g; 500 g @ 900 = 1.80/g; 1,000 g @ 1,700 = 1.70/g.
    const result = estimateUnitCost({
      avgUnitCost: null,
      options: [
        { packSize: d("200"), latestPrice: d("400") },
        { packSize: d("500"), latestPrice: d("900") },
        { packSize: d("1000"), latestPrice: d("1700") },
      ],
    });
    expect([result.value?.toFixed(2), result.source]).toEqual(["1.70", "LATEST_PRICE"]);
  });

  it("stock value is stock × WAC unrounded (G-04 value Rs. 3,200 within 0.00001)", () => {
    const value = stockValue(state("1500", "2.13333333"));
    expect(value.toFixed(6)).toBe("3199.999995");
  });

  it("low stock is inclusive at the threshold and off at threshold 0", () => {
    expect(isLowStock(d("500"), d("500"))).toBe(true);
    expect(isLowStock(d("500.0001"), d("500"))).toBe(false);
    expect(isLowStock(d("0"), d("0"))).toBe(false);
  });
});
