import DecimalJs from "decimal.js";

/**
 * The one Decimal for domain maths (ARCHITECTURE §4.1): 40 significant digits, half-up.
 * A clone, so it never changes the configuration of Prisma's own Decimal.
 */
export const Decimal = DecimalJs.clone({ precision: 40, rounding: DecimalJs.ROUND_HALF_UP });
export type Decimal = DecimalJs;

/** Column scales (ARCH §4.1). Values are rounded to these only when persisting. */
export const SCALE = {
  money: 4,
  unitCost: 8,
  qty: 4,
  factor: 10,
  gramsPerUnit: 4,
} as const;

const PLAIN_DECIMAL = /^(-)?(\d+)(?:\.(\d+))?$/;

export type ParseDecimalOptions = {
  /** Most decimal places allowed (default 4). */
  maxDp?: number;
  /** Allow a leading minus sign (default false). */
  allowNegative?: boolean;
  /** Inclusive bounds, as decimal strings. */
  min?: string;
  max?: string;
  /** Reject zero (default false). */
  positive?: boolean;
};

/**
 * Parses a plain decimal string such as "1500" or "2.13". Exponents, "NaN", "Infinity",
 * thousands separators, signs (unless allowed) and too many decimal places are rejected, so
 * user input never reaches `new Decimal` unchecked (ARCH §9). Returns null when invalid.
 */
export function parseDecimal(value: string, options: ParseDecimalOptions = {}): Decimal | null {
  const { maxDp = 4, allowNegative = false, min, max, positive = false } = options;
  const match = PLAIN_DECIMAL.exec(value.trim());
  if (!match) return null;
  const [, sign, whole = "", fraction = ""] = match;
  if (sign && !allowNegative) return null;
  if (fraction.length > maxDp) return null;
  // 28 integer digits is far beyond any column; it keeps absurd input out of the maths.
  if (whole.length > 28) return null;
  const parsed = new Decimal(`${sign ?? ""}${whole}${fraction ? `.${fraction}` : ""}`);
  if (positive && parsed.lte(0)) return null;
  if (min !== undefined && parsed.lt(min)) return null;
  if (max !== undefined && parsed.gt(max)) return null;
  // "-0" is zero, not negative.
  return parsed.isZero() ? new Decimal(0) : parsed;
}

/** A Decimal, or a decimal string from the database or a trusted snapshot. */
export function toDecimal(value: Decimal | string): Decimal {
  return new Decimal(value);
}

/** Rounds half-up to `scale` places and returns the fixed string to store (ARCH §4.1). */
export function toDbString(value: Decimal, scale: number): string {
  return value.toFixed(scale, Decimal.ROUND_HALF_UP);
}

/** Rounds half-up to `scale` places (the value a column of that scale would hold). */
export function roundTo(value: Decimal, scale: number): Decimal {
  return value.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP);
}
