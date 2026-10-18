import { z } from "zod";

// Setting keys and their defaults. Values are stored as text and parsed per key (ARCH §5.2).
export const OVEN_RATE_KEY = "oven_rate_lkr_per_hour";
/** The plan's oven rate: Rs. 150 per hour (HARU_Admin_System_Plan.md §7). */
export const DEFAULT_OVEN_RATE = "150.0000";

const OVEN_RATE_MAX_CENTS = 100_000n * 100n;
const OVEN_RATE_PATTERN = /^(\d{1,6})(?:\.(\d{1,2}))?$/;

/** Whole cents as a BigInt, so the range check never goes through a JS float. */
function toCents(value: string): bigint | null {
  const match = OVEN_RATE_PATTERN.exec(value);
  if (!match) return null;
  const [, whole = "0", fraction = ""] = match;
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

/** Rs. per hour: more than 0, at most 100,000, at most 2 decimal places. */
export const ovenRateSchema = z.object({
  ovenRate: z
    .string()
    .trim()
    .min(1, "Enter the oven rate")
    .regex(OVEN_RATE_PATTERN, "Enter an amount such as 150 or 150.50 (at most 2 decimal places)")
    .refine((value) => (toCents(value) ?? 0n) > 0n, "The oven rate must be more than Rs. 0")
    .refine(
      (value) => (toCents(value) ?? 0n) <= OVEN_RATE_MAX_CENTS,
      "The oven rate can be at most Rs. 100,000 per hour",
    ),
});
export type OvenRateInput = z.infer<typeof ovenRateSchema>;

/** "150" → "150.0000": the stored form, at the money column scale (4 dp). */
export function toStoredRate(value: string): string {
  const [whole = "0", fraction = ""] = value.split(".");
  return `${BigInt(whole).toString()}.${fraction.padEnd(4, "0")}`;
}

/** "150.0000" → "150.00": the form's value. Stored rates have at most 2 significant dp. */
export function toInputRate(stored: string): string {
  const [whole = "0", fraction = ""] = stored.split(".");
  return `${whole}.${fraction.padEnd(2, "0").slice(0, 2)}`;
}
