// Stock and weighted-average cost (ARCHITECTURE §4.3–4.6). Pure: no I/O, no Prisma.
import { Decimal, SCALE, roundTo, type Decimal as DecimalValue } from "@haru/domain/decimal";

/** An ingredient's stock as stored: quantity in the base unit and Rs per base unit. */
export type StockState = { stockQty: DecimalValue; avgUnitCost: DecimalValue | null };

/** A stock change after it is applied, rounded to the column scales it is stored at. */
export type StockChange = {
  /** Signed change in the base unit (4 dp). */
  qtyDelta: DecimalValue;
  /** Rs per base unit for this movement (8 dp). */
  unitCost: DecimalValue;
  /** Signed value change in Rs (4 dp). */
  valueDelta: DecimalValue;
  stockAfter: DecimalValue;
  avgUnitCostAfter: DecimalValue;
};

export type OutgoingFailure = { code: "INSUFFICIENT_STOCK" | "NO_COST_BASIS" | "INVALID_QTY" };

/** The amounts of a purchase of `packs` packs (§4.3). Nothing is rounded here. */
export function purchaseTotals(input: {
  packs: number;
  packSize: DecimalValue;
  pricePerPack: DecimalValue;
}): { qty: DecimalValue; total: DecimalValue; unitCost: DecimalValue } {
  const packs = new Decimal(input.packs);
  const qty = packs.times(input.packSize);
  const total = packs.times(input.pricePerPack);
  return { qty, total, unitCost: total.div(qty) };
}

/**
 * Stock arriving at a known total cost: a purchase, a positive adjustment, opening stock or a
 * reversal of an outgoing movement (§4.3, §4.5). Into empty stock (or with no WAC yet) the WAC
 * becomes the incoming unit cost, so a stale WAC is ignored (G-12, D-06).
 */
export function applyIncoming(
  state: StockState,
  incoming: { qty: DecimalValue; totalCost: DecimalValue },
): StockChange {
  // The quantity is rounded to the stored scale first, so qty_delta and stock_after always agree
  // and the ledger replays exactly (ARCH §8.3).
  const qty = roundTo(incoming.qty, SCALE.qty);
  if (qty.lte(0)) throw new RangeError("Incoming quantity must be more than 0");
  if (incoming.totalCost.isNegative()) throw new RangeError("Incoming cost can't be negative");
  const unitCost = incoming.totalCost.div(qty);
  const stockAfter = state.stockQty.plus(qty);
  const newAvg =
    state.stockQty.isZero() || state.avgUnitCost === null
      ? unitCost
      : state.stockQty.times(state.avgUnitCost).plus(incoming.totalCost).div(stockAfter);
  return {
    qtyDelta: qty,
    unitCost: roundTo(unitCost, SCALE.unitCost),
    valueDelta: roundTo(incoming.totalCost, SCALE.money),
    stockAfter: roundTo(stockAfter, SCALE.qty),
    avgUnitCostAfter: roundTo(newAvg, SCALE.unitCost),
  };
}

/**
 * Stock leaving at the current WAC: consumption, waste or a negative adjustment (§4.4). The WAC
 * is unchanged, and kept when stock reaches 0. Stock never goes negative.
 */
export function applyOutgoing(
  state: StockState,
  requested: DecimalValue,
): { ok: true; change: StockChange } | ({ ok: false } & OutgoingFailure) {
  // Rounded to the stored scale first (see applyIncoming): e.g. a scaled 33.33335 g.
  const qty = roundTo(requested, SCALE.qty);
  if (qty.lte(0)) return { ok: false, code: "INVALID_QTY" };
  // The request itself must fit: 10.00001 g out of 10 g is refused, not rounded down to fit.
  if (requested.gt(state.stockQty)) return { ok: false, code: "INSUFFICIENT_STOCK" };
  if (state.avgUnitCost === null) return { ok: false, code: "NO_COST_BASIS" };
  return {
    ok: true,
    change: {
      qtyDelta: qty.negated(),
      unitCost: roundTo(state.avgUnitCost, SCALE.unitCost),
      valueDelta: roundTo(qty.times(state.avgUnitCost).negated(), SCALE.money),
      stockAfter: roundTo(state.stockQty.minus(qty), SCALE.qty),
      avgUnitCostAfter: roundTo(state.avgUnitCost, SCALE.unitCost),
    },
  };
}

/**
 * Stock leaving at a given unit cost rather than the WAC: reversing a purchase takes it back at
 * the price paid (ARCH §6.3). The remaining stock keeps the value that is left, so the WAC moves;
 * past movements are not recomputed (D-09). Refused if stock is short or the remaining value
 * would go below 0 (later cheaper purchases and consumption already used that value).
 */
export function applyOutgoingAtCost(
  state: StockState,
  outgoing: { qty: DecimalValue; unitCost: DecimalValue },
):
  | { ok: true; change: StockChange }
  | { ok: false; code: "INSUFFICIENT_STOCK" | "INVALID_QTY" | "VALUE_BELOW_ZERO" } {
  const qty = roundTo(outgoing.qty, SCALE.qty);
  if (qty.lte(0)) return { ok: false, code: "INVALID_QTY" };
  if (outgoing.qty.gt(state.stockQty)) return { ok: false, code: "INSUFFICIENT_STOCK" };
  const value = qty.times(outgoing.unitCost);
  const stockAfter = state.stockQty.minus(qty);
  const valueAfter = stockValue(state).minus(value);
  // Within half a unit of the stored scale is rounding noise, not a real shortfall.
  if (valueAfter.lt(new Decimal("-0.00005"))) return { ok: false, code: "VALUE_BELOW_ZERO" };
  const avgAfter = stockAfter.isZero()
    ? (state.avgUnitCost ?? outgoing.unitCost)
    : Decimal.max(valueAfter, 0).div(stockAfter);
  return {
    ok: true,
    change: {
      qtyDelta: qty.negated(),
      unitCost: roundTo(outgoing.unitCost, SCALE.unitCost),
      valueDelta: roundTo(value.negated(), SCALE.money),
      stockAfter: roundTo(stockAfter, SCALE.qty),
      avgUnitCostAfter: roundTo(avgAfter, SCALE.unitCost),
    },
  };
}

/** Stock value for display: stock × WAC (0 when there is no WAC yet). */
export function stockValue(state: StockState): DecimalValue {
  return state.avgUnitCost === null ? new Decimal(0) : state.stockQty.times(state.avgUnitCost);
}

export type UnitCostSource = "WAC" | "LATEST_PRICE" | "NONE";

/**
 * The unit cost estimates use, even when stock is empty (§4.6): the WAC if known, else the
 * cheapest latest price per base unit over the saved pack sizes, else none.
 */
export function estimateUnitCost(input: {
  avgUnitCost: DecimalValue | null;
  options: readonly { packSize: DecimalValue; latestPrice: DecimalValue | null }[];
}): { value: DecimalValue | null; source: UnitCostSource } {
  if (input.avgUnitCost !== null) return { value: input.avgUnitCost, source: "WAC" };
  let cheapest: DecimalValue | null = null;
  for (const option of input.options) {
    if (option.latestPrice === null || option.packSize.lte(0)) continue;
    const perUnit = option.latestPrice.div(option.packSize);
    if (cheapest === null || perUnit.lt(cheapest)) cheapest = perUnit;
  }
  return cheapest === null
    ? { value: null, source: "NONE" }
    : { value: cheapest, source: "LATEST_PRICE" };
}

/** Low stock (D-30): a threshold above 0 is set and stock is at or below it. */
export function isLowStock(stockQty: DecimalValue, threshold: DecimalValue): boolean {
  return threshold.gt(0) && stockQty.lte(threshold);
}
