import { Decimal, SCALE, roundTo, type Decimal as DecimalValue } from "./decimal";

/** Groups the integer digits in threes ("1234567" → "1,234,567"), as en-LK does. */
export function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** A fixed-point string with grouped thousands, e.g. "-1,234.50". */
export function formatGrouped(value: DecimalValue, dp: number): string {
  const fixed = value.toFixed(dp, Decimal.ROUND_HALF_UP);
  const negative = fixed.startsWith("-");
  const [whole = "0", fraction] = (negative ? fixed.slice(1) : fixed).split(".");
  const body =
    fraction === undefined ? groupThousands(whole) : `${groupThousands(whole)}.${fraction}`;
  // Rounding can turn a tiny negative into "-0.00"; show it as zero.
  const isZero = /^[0.,]*$/.test(body);
  return negative && !isZero ? `-${body}` : body;
}

/** Rupees for display: `Rs. 1,234.50` (2 dp, half-up, ARCH §4.1). Negative: `-Rs. 12.00`. */
export function formatLKR(value: DecimalValue | string): string {
  const grouped = formatGrouped(new Decimal(value), 2);
  return grouped.startsWith("-") ? `-Rs. ${grouped.slice(1)}` : `Rs. ${grouped}`;
}

/** Rounds a money amount to the stored scale (4 dp, half-up). */
export function roundMoney(value: DecimalValue): DecimalValue {
  return roundTo(value, SCALE.money);
}

/** A scale factor for display, 4 dp (e.g. "1.4000"). */
export function formatFactor(value: DecimalValue | string): string {
  return new Decimal(value).toFixed(4, Decimal.ROUND_HALF_UP);
}
