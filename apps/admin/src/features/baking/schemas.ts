import { z } from "zod";
import { SCALE, parseDecimal, toDbString } from "@haru/domain/decimal";
import { isIsoDay } from "@/lib/dates";
import { hasNoNul } from "@/lib/names";

// Shared by the session editor and the server (ARCH §3.2). The client sends inputs only: the
// server recomputes every cost (ARCH §9). Nothing here goes through a JS float.

export const MAX_COOKIES = 100_000;
/** One session can't run longer than a day; the database checks it too (D-44). */
export const MAX_OVEN_MINUTES = 1440;
export const MAX_ITEMS = 20;
const MAX_COOKIE_WEIGHT_G = "10000";
const MAX_TEMPERATURE_C = 400;

const idempotencyKey = z.uuid({ error: "Reload the page and try again" });
export const sessionIdSchema = z.uuid({ error: "Unknown baking session" });
const lockVersion = z
  .number({ error: "Reload the page and try again" })
  .int("Reload the page and try again")
  .min(0, "Reload the page and try again")
  // The column is a 32-bit integer.
  .max(2_147_483_647, "Reload the page and try again");

/** A whole number typed in a text field, between min and max. */
function wholeNumber(label: string, min: number, max: number, required: string) {
  return z
    .string({ error: required })
    .trim()
    .regex(/^\d{1,6}$/, `Enter a whole number for ${label}`)
    .transform((value) => +value)
    .refine(
      (value) => value >= min && value <= max,
      `Enter ${label} from ${min.toLocaleString("en-LK")} to ${max.toLocaleString("en-LK")}`,
    );
}

/** An optional whole number: empty means none. */
function optionalWholeNumber(label: string, min: number, max: number) {
  return z
    .string()
    .trim()
    .optional()
    .refine(
      (value) => !value || (/^\d{1,6}$/.test(value) && +value >= min && +value <= max),
      `Enter ${label} from ${min.toLocaleString("en-LK")} to ${max.toLocaleString("en-LK")}, or leave it empty`,
    )
    .transform((value) => (value ? +value : null));
}

/** One cookie type in the session; the live preview validates items one by one. */
export const sessionItemSchema = z
  .object({
    recipeVersionId: z.uuid({ error: "Choose a cookie type" }),
    cookieWeightG: z
      .string({ error: "Enter the raw weight per cookie" })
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
    cookiesProduced: wholeNumber("cookies produced", 1, MAX_COOKIES, "Enter the cookies produced"),
    wasteCount: z
      .string()
      .trim()
      .optional()
      .refine(
        (value) => !value || /^\d{1,6}$/.test(value),
        "Enter a whole number of wasted cookies",
      )
      .transform((value) => (value ? +value : 0)),
  })
  // cookies produced = saleable + waste (plan §13, D-03).
  .refine((item) => item.wasteCount <= item.cookiesProduced, {
    path: ["wasteCount"],
    message: "Waste can't be more than the cookies produced",
  });

const ovenHours = wholeNumber("hours", 0, 24, "Enter the oven hours (0 if none)");
const ovenMinutes = wholeNumber("minutes", 0, 59, "Enter the oven minutes (0 if none)");

/** The oven time on its own, in minutes, for the live preview. */
export const ovenTimeSchema = z
  .object({ ovenHours, ovenMinutes })
  .transform((value) => value.ovenHours * 60 + value.ovenMinutes)
  .refine((minutes) => minutes <= MAX_OVEN_MINUTES, "The oven time can be at most 24 hours");

/** What the draft editor sends. Oven time is typed as hours and minutes and stored in minutes. */
const sessionFields = z
  .object({
    bakedOn: z
      .string({ error: "Enter the baking date" })
      .trim()
      .refine(isIsoDay, "Enter a valid date")
      .refine(
        (day) => day >= "2000-01-01" && day <= "2099-12-31",
        "Enter a date from 2000 to 2099",
      ),
    ovenHours,
    ovenMinutes,
    ovenTemperatureC: optionalWholeNumber("a temperature in °C", 1, MAX_TEMPERATURE_C),
    preheatMinutes: optionalWholeNumber("preheating minutes", 0, MAX_OVEN_MINUTES),
    notes: z
      .string()
      .trim()
      .max(1000, "Notes can be at most 1000 characters")
      // Postgres text can't store a NUL character (it would fail the save, not validate).
      .refine(hasNoNul, "Notes can't contain a NUL character")
      .optional()
      .transform((value) => value || null),
    items: z
      .array(sessionItemSchema, { error: "Add at least one cookie type" })
      .min(1, "Add at least one cookie type")
      .max(MAX_ITEMS, `A session can have at most ${MAX_ITEMS} cookie types`),
  })
  .superRefine((value, ctx) => {
    if (value.ovenHours * 60 + value.ovenMinutes > MAX_OVEN_MINUTES) {
      ctx.addIssue({
        code: "custom",
        path: ["ovenHours"],
        message: "The oven time can be at most 24 hours",
      });
    }
    // One item per recipe version (D-10).
    const seen = new Set<string>();
    value.items.forEach((item, index) => {
      if (seen.has(item.recipeVersionId)) {
        ctx.addIssue({
          code: "custom",
          path: ["items", index, "recipeVersionId"],
          message: "This recipe version is already in the session",
        });
      }
      seen.add(item.recipeVersionId);
    });
  });

function toDraft({ ovenHours, ovenMinutes, ...rest }: z.output<typeof sessionFields>) {
  return { ...rest, ovenMinutes: ovenHours * 60 + ovenMinutes };
}
export type DraftFields = ReturnType<typeof toDraft>;

export const createDraftSchema = sessionFields
  .and(z.object({ idempotencyKey }))
  .transform(({ idempotencyKey: key, ...value }) => ({ ...toDraft(value), idempotencyKey: key }));
export type CreateDraftFormInput = z.input<typeof createDraftSchema>;
export type CreateDraftInput = z.output<typeof createDraftSchema>;

/** A save must name the version of the draft it was opened on (optimistic locking). */
export const updateDraftSchema = sessionFields
  .and(z.object({ sessionId: sessionIdSchema, lockVersion }))
  .transform(({ sessionId, lockVersion: version, ...value }) => ({
    ...toDraft(value),
    sessionId,
    lockVersion: version,
  }));
export type UpdateDraftFormInput = z.input<typeof updateDraftSchema>;
export type UpdateDraftInput = z.output<typeof updateDraftSchema>;

export const cancelDraftSchema = z.object({ sessionId: sessionIdSchema, lockVersion });
export type CancelDraftInput = z.output<typeof cancelDraftSchema>;

// ---------------------------------------------------------------------------
// Session list (T7.3)
// ---------------------------------------------------------------------------

export const SESSION_STATUSES = ["DRAFT", "CONFIRMED", "CANCELLED", "REVERSED"] as const;
export type BakingStatus = (typeof SESSION_STATUSES)[number];
export const STATUS_LABEL: Record<BakingStatus, string> = {
  DRAFT: "Draft",
  CONFIRMED: "Confirmed",
  CANCELLED: "Cancelled",
  REVERSED: "Reversed",
};

const filterDay = z.string().refine(isIsoDay).optional().catch(undefined);

/** The list's URL (?status=&from=&to=). Bad values fall back to "all". */
export const sessionFiltersSchema = z.object({
  status: z.enum(SESSION_STATUSES).optional().catch(undefined),
  from: filterDay,
  to: filterDay,
});
export type SessionFilters = z.output<typeof sessionFiltersSchema>;

// ---------------------------------------------------------------------------
// Confirmation and correction (M8)
// ---------------------------------------------------------------------------

/** Confirming needs the draft version that was reviewed (optimistic locking, §6.2). */
export const confirmSessionSchema = z.object({ sessionId: sessionIdSchema, lockVersion });
export type ConfirmSessionInput = z.output<typeof confirmSessionSchema>;

export const reverseSessionSchema = z.object({
  sessionId: sessionIdSchema,
  reason: z
    .string({ error: "Enter the reason for reversing" })
    .trim()
    .min(1, "Enter the reason for reversing")
    .max(500, "The reason can be at most 500 characters")
    // Postgres text can't store a NUL character.
    .refine(hasNoNul, "The reason can't contain a NUL character")
    .transform((value) => value.replace(/\s+/g, " ")),
});
export type ReverseSessionInput = z.output<typeof reverseSessionSchema>;

export const duplicateSessionSchema = z.object({ sessionId: sessionIdSchema });
export type DuplicateSessionInput = z.output<typeof duplicateSessionSchema>;
