import { Decimal } from "@haru/domain/decimal";
import { formatGrouped, formatLKR } from "@haru/domain/money";

/** A difference in rupees with its sign: "+Rs. 27.50", "-Rs. 3.00", "Rs. 0.00". */
export function formatSignedLKR(value: string): string {
  const shown = formatLKR(value);
  return new Decimal(value).toDecimalPlaces(2).gt(0) ? `+${shown}` : shown;
}

/** A percentage to 1 dp, optionally signed: "12.5 %", "+4.7 %". Null is "—". */
export function formatPercent(value: string | null, { signed = false } = {}): string {
  if (value === null) return "—";
  const shown = formatGrouped(new Decimal(value), 1);
  return `${signed && new Decimal(shown.replace(/,/g, "")).gt(0) ? "+" : ""}${shown} %`;
}

/** A cookie count that can be fractional (expected yield), to 1 dp. */
export function formatCount(value: string): string {
  return formatGrouped(new Decimal(value), 1);
}

/** A count difference with its sign, to 1 dp: "+1.5", "-2.0", "0.0". */
export function formatSignedCount(value: string): string {
  const shown = formatCount(value);
  return new Decimal(shown.replace(/,/g, "")).gt(0) ? `+${shown}` : shown;
}
