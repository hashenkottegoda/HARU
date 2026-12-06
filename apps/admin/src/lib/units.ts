import {
  Decimal,
  SCALE,
  parseDecimal,
  toDbString,
  type Decimal as DecimalValue,
} from "@haru/domain/decimal";
import { formatGrouped, formatLKR } from "@haru/domain/money";

/** Units that stock and recipe quantities are stored in (ARCHITECTURE §4.2). */
export const BASE_UNITS = ["G", "ML", "PIECE"] as const;
export type BaseUnit = (typeof BASE_UNITS)[number];

/** The largest base-unit quantity a Decimal(14,4) column holds. */
export const MAX_BASE_QTY = "9999999999.9999";

/** Units a form may accept. kg and L are converted to the base unit before validation. */
export const INPUT_UNITS = {
  G: ["g", "kg"],
  ML: ["ml", "l"],
  PIECE: ["piece"],
} as const satisfies Record<BaseUnit, readonly string[]>;
export type InputUnit = (typeof INPUT_UNITS)[BaseUnit][number];

const INPUT_FACTOR: Record<InputUnit, number> = { g: 1, kg: 1000, ml: 1, l: 1000, piece: 1 };

export const UNIT_SYMBOL: Record<BaseUnit, string> = { G: "g", ML: "ml", PIECE: "pcs" };
export const INPUT_UNIT_LABEL: Record<InputUnit, string> = {
  g: "g",
  kg: "kg",
  ml: "ml",
  l: "L",
  piece: "pieces",
};
export const BASE_UNIT_LABEL: Record<BaseUnit, string> = {
  G: "Grams (g)",
  ML: "Millilitres (ml)",
  PIECE: "Pieces",
};

export function isInputUnitFor(baseUnit: BaseUnit, unit: string): unit is InputUnit {
  return (INPUT_UNITS[baseUnit] as readonly string[]).includes(unit);
}

/** An input quantity in the base unit: 1.5 kg → 1500 g, 2 L → 2000 ml. */
export function toBaseQty(qty: DecimalValue, unit: InputUnit): DecimalValue {
  return qty.times(INPUT_FACTOR[unit]);
}

/** The most decimal places an input may have so its base-unit value fits 4 dp. */
export function inputMaxDp(unit: InputUnit): number {
  return unit === "kg" || unit === "l" ? 7 : 4;
}

/**
 * A quantity typed in `unit`, converted to the base unit as a 4 dp string. Null when invalid:
 * not a plain number, too many decimal places for the unit, not above 0, or too large.
 */
export function baseQtyFromInput(value: string, unit: InputUnit): string | null {
  const parsed = parseDecimal(value, { maxDp: inputMaxDp(unit), positive: true });
  if (!parsed) return null;
  const base = toBaseQty(parsed, unit);
  if (base.decimalPlaces() > SCALE.qty || base.gt(MAX_BASE_QTY)) return null;
  // Pieces are counted whole in packs, stock changes and standard recipes.
  if (unit === "piece" && !base.isInteger()) return null;
  return toDbString(base, SCALE.qty);
}

/**
 * A quantity for display (ARCH §4.1): g/ml to 1 dp, pieces to at most 2 dp (1.4 eggs). With
 * `summary`, 1000 g or more is shown in kg (and ml in L), to at most 3 dp.
 */
export function formatQty(
  value: DecimalValue | string,
  unit: BaseUnit,
  { summary = false }: { summary?: boolean } = {},
): string {
  const qty = new Decimal(value);
  if (unit === "PIECE") {
    const shown = trimZeros(formatGrouped(qty, 2));
    return `${shown} ${shown === "1" ? "pc" : "pcs"}`;
  }
  if (summary && qty.abs().gte(1000)) {
    return `${trimZeros(formatGrouped(qty.div(1000), 3))} ${unit === "G" ? "kg" : "L"}`;
  }
  return `${formatGrouped(qty, 1)} ${UNIT_SYMBOL[unit]}`;
}

/** "1.40" → "1.4", "2.00" → "2". Only trailing zeros after the decimal point are removed. */
function trimZeros(fixed: string): string {
  return fixed.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

/** Dough weight of a quantity (ARCH §4.2): qty × grams per unit. */
export function doughGrams(qty: DecimalValue, gramsPerUnit: DecimalValue | string): DecimalValue {
  return qty.times(gramsPerUnit);
}

/**
 * A cost per base unit, shown the way it is bought: Rs per kg for g, per L for ml, per piece.
 * Rs per gram would round most ingredients to Rs. 0.00.
 */
export function formatUnitCost(costPerBaseUnit: DecimalValue | string, unit: BaseUnit): string {
  const cost = new Decimal(costPerBaseUnit);
  if (unit === "PIECE") return `${formatLKR(cost)} / pc`;
  return `${formatLKR(cost.times(1000))} / ${unit === "G" ? "kg" : "L"}`;
}
