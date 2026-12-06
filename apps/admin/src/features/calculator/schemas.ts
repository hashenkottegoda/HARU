import { z } from "zod";
import { SCALE, parseDecimal, toDbString } from "@haru/domain/decimal";
import { hasNoNul } from "@/lib/names";

// Shared by the calculator form and the server (ARCH §3.2). Nothing here goes through a JS float.

export const MAX_COOKIES = 100_000;
/** 10 kg: far above any cookie, as for a recipe's standard weight. */
const MAX_COOKIE_WEIGHT_G = "10000";

/** What the admin types: how many cookies, and grams of raw dough per cookie. */
export const calculatorInputSchema = z.object({
  cookies: z
    .string({ error: "Enter the number of cookies" })
    .trim()
    .regex(/^\d{1,6}$/, "Enter a whole number of cookies")
    .transform((value) => +value)
    .refine(
      (value) => value >= 1 && value <= MAX_COOKIES,
      `Enter between 1 and ${MAX_COOKIES.toLocaleString("en-LK")} cookies`,
    ),
  cookieWeightG: z
    .string({ error: "Enter the cookie weight" })
    .trim()
    .refine(
      (value) =>
        parseDecimal(value, { maxDp: 4, positive: true, max: MAX_COOKIE_WEIGHT_G }) !== null,
      "Enter a weight above 0 and up to 10,000 g, with at most 4 decimal places",
    )
    .transform((value) => {
      const weight = parseDecimal(value);
      // Zod skips transforms after a failed refinement, so this is always a parsed value.
      if (weight === null) throw new Error("A weight that failed validation reached a transform");
      return toDbString(weight, SCALE.qty);
    }),
});
export type CalculatorInput = z.output<typeof calculatorInputSchema>;

/** A day. */
export const MAX_OVEN_MINUTES = 1440;

/**
 * Optional expected oven time (ARCH §4.10): empty means no oven estimate. When given, the
 * estimate adds minutes / 60 × the oven rate (one cookie type, so it takes all of it).
 */
export const expectedOvenMinutesField = z
  .string()
  .trim()
  .optional()
  .refine(
    (value) => !value || (/^\d{1,4}$/.test(value) && +value <= MAX_OVEN_MINUTES),
    `Enter whole minutes from 0 to ${MAX_OVEN_MINUTES.toLocaleString("en-LK")}, or leave it empty`,
  )
  .transform((value) => (value ? +value : null));

const uuidOrUndefined = z.uuid().optional().catch(undefined);
const textOrUndefined = z.string().max(20).optional().catch(undefined);

/** The calculator's URL (?type=&version=&cookies=&weight=). Bad values fall back to defaults. */
export const calculatorParamsSchema = z.object({
  type: uuidOrUndefined,
  /** Print sheets only: "1" shows the cost section (off by default when sharing, ARCH §7.6). */
  costs: z
    .enum(["1"])
    .optional()
    .catch(undefined)
    .transform((value) => value === "1"),
  version: uuidOrUndefined,
  cookies: textOrUndefined,
  weight: textOrUndefined,
  oven: textOrUndefined,
});
export type CalculatorParams = z.output<typeof calculatorParamsSchema>;

/**
 * "Save calculation": the inputs only. Totals are never accepted from the client; the server
 * recomputes and snapshots them (ARCH §9). z.object drops any other field that is sent.
 */
export const saveCalculationSchema = calculatorInputSchema.extend({
  expectedOvenMinutes: expectedOvenMinutesField,
  idempotencyKey: z.uuid({ error: "Reload the page and try again" }),
  recipeVersionId: z.uuid({ error: "Choose a recipe version" }),
  name: z
    .string()
    .trim()
    .max(100, "Name can be at most 100 characters")
    .refine(hasNoNul, "Name can't contain a NUL character")
    .optional()
    .transform((value) => (value ? value.replace(/\s+/g, " ") : null)),
});
export type SaveCalculationInput = z.output<typeof saveCalculationSchema>;

export const calculationIdSchema = z.uuid({ error: "Unknown calculation" });

export const archiveCalculationSchema = z.object({
  calculationId: calculationIdSchema,
  archived: z.boolean(),
});

/** Saved list filters from the URL (?archived=1). Bad values fall back to defaults. */
export const calculationFiltersSchema = z.object({
  archived: z
    .enum(["1"])
    .optional()
    .catch(undefined)
    .transform((value) => value === "1"),
});
