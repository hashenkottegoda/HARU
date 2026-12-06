import { z } from "zod";
import { SCALE, parseDecimal, toDbString } from "@haru/domain/decimal";
import { hasNoNul, normalizeName } from "@/lib/names";
import { MAX_BASE_QTY, baseQtyFromInput, type InputUnit } from "@/lib/units";
import { IMAGE_MAX_BYTES } from "./image-type";

// Shared by the recipe forms and the server (ARCH §3.2). Quantities arrive as strings in the
// unit the admin typed and leave in the ingredient's base unit at 4 dp; the service checks the
// unit against the ingredient. Nothing here goes through a JS float.

const NAME_MAX = 100;
export const MAX_LINES = 100;
/** 10 kg: far above any cookie. */
const MAX_COOKIE_WEIGHT_G = "10000";
export const MAX_YIELD = 100_000;

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} can be at most ${max} characters`)
    .refine(hasNoNul, `${label} can't contain a NUL character`)
    .optional()
    .transform((value) => (value ? value : null));

const idempotencyKey = z.uuid({ error: "Reload the page and try again" });
export const recipeIdSchema = z.uuid({ error: "Unknown cookie type" });

const inputUnitField = z.enum(["g", "kg", "ml", "l", "piece"], { error: "Choose a unit" });

const qtyMessage = (unit: InputUnit) =>
  unit === "piece"
    ? "Enter a whole number of pieces above 0"
    : unit === "kg" || unit === "l"
      ? "Enter an amount above 0 (at most 7 decimal places)"
      : "Enter an amount above 0 (at most 4 decimal places)";

/** A value the refinements already accepted. Zod skips transforms after a failed refinement. */
function accepted<T>(value: T | null): T {
  if (value === null) throw new Error("A value that failed validation reached a transform");
  return value;
}

const gramsOptions = { maxDp: 4, positive: true, max: MAX_BASE_QTY } as const;

// ---------------------------------------------------------------------------
// Cookie types (not versioned: name and description, D-05)
// ---------------------------------------------------------------------------

const cookieTypeFields = {
  name: z
    .string({ error: "Enter a name" })
    .transform(normalizeName)
    .pipe(
      z
        .string()
        .min(1, "Enter a name")
        .max(NAME_MAX, `Name can be at most ${NAME_MAX} characters`)
        .refine(hasNoNul, "Name can't contain a NUL character"),
    ),
  description: optionalText(1000, "Description"),
};

// ---------------------------------------------------------------------------
// Recipe versions: every save creates a new one (ARCH §4.7)
// ---------------------------------------------------------------------------

const recipeLineSchema = z.object({
  ingredientId: z.uuid({ error: "Choose an ingredient" }),
  qty: z.string({ error: "Enter a quantity" }).trim(),
  unit: inputUnitField,
  note: optionalText(200, "Note"),
});

const versionFields = {
  lines: z
    .array(recipeLineSchema, { error: "Add at least one ingredient" })
    .min(1, "Add at least one ingredient")
    .max(MAX_LINES, `A recipe can have at most ${MAX_LINES} ingredients`),
  /** Grams of raw dough per standard cookie. */
  standardCookieWeightG: z
    .string({ error: "Enter the cookie weight" })
    .trim()
    .min(1, "Enter the cookie weight")
    .refine(
      (value) =>
        parseDecimal(value, { maxDp: 4, positive: true, max: MAX_COOKIE_WEIGHT_G }) !== null,
      "Enter a weight above 0 and up to 10,000 g, with at most 4 decimal places",
    )
    .transform((value) => toDbString(accepted(parseDecimal(value)), SCALE.qty)),
  expectedYield: z
    .string({ error: "Enter the expected yield" })
    .trim()
    .regex(/^\d{1,6}$/, "Enter a whole number of cookies")
    .transform((value) => +value)
    .refine(
      (value) => value >= 1 && value <= MAX_YIELD,
      `Enter between 1 and ${MAX_YIELD.toLocaleString("en-LK")} cookies`,
    ),
  /** Optional: when empty, the estimate is the base dough weight (ARCH §4.7). */
  measuredDoughG: z
    .string()
    .trim()
    .optional()
    .refine(
      (value) => !value || parseDecimal(value, gramsOptions) !== null,
      "Enter a weight above 0 g, with at most 4 decimal places",
    )
    .transform((value) =>
      value ? toDbString(accepted(parseDecimal(value, gramsOptions)), SCALE.qty) : null,
    ),
  notes: optionalText(1000, "Notes"),
};

type VersionValue = z.output<z.ZodObject<typeof versionFields>>;

function refineLines(value: { lines: z.output<typeof recipeLineSchema>[] }, ctx: z.RefinementCtx) {
  const seen = new Set<string>();
  value.lines.forEach((line, index) => {
    if (line.qty === "") {
      ctx.addIssue({ code: "custom", path: ["lines", index, "qty"], message: "Enter a quantity" });
    } else if (baseQtyFromInput(line.qty, line.unit) === null) {
      ctx.addIssue({
        code: "custom",
        path: ["lines", index, "qty"],
        message: qtyMessage(line.unit),
      });
    }
    if (seen.has(line.ingredientId)) {
      ctx.addIssue({
        code: "custom",
        path: ["lines", index, "ingredientId"],
        message: "This ingredient is already in the recipe",
      });
    }
    seen.add(line.ingredientId);
  });
}

function transformVersion(value: VersionValue) {
  return {
    lines: value.lines.map((line) => ({
      ingredientId: line.ingredientId,
      /** In the ingredient's base unit; the service checks the unit matches it. */
      qty: accepted(baseQtyFromInput(line.qty, line.unit)),
      unit: line.unit,
      note: line.note,
    })),
    standardCookieWeightG: value.standardCookieWeightG,
    expectedYield: value.expectedYield,
    measuredDoughG: value.measuredDoughG,
    notes: value.notes,
  };
}
export type RecipeVersionInput = ReturnType<typeof transformVersion>;

/** A new cookie type with its first recipe version. */
export const createCookieTypeSchema = z
  .object({ idempotencyKey, ...cookieTypeFields, ...versionFields })
  .superRefine(refineLines)
  .transform(({ idempotencyKey, name, description, ...version }) => ({
    idempotencyKey,
    name,
    description,
    version: transformVersion(version),
  }));
export type CreateCookieTypeFormInput = z.input<typeof createCookieTypeSchema>;
export type CreateCookieTypeInput = z.output<typeof createCookieTypeSchema>;

/**
 * A recipe edit, saved as version n+1. `baseVersionId` is the version the form was opened on:
 * if another save made a newer version since, this one is refused instead of overwriting it.
 */
export const saveRecipeVersionSchema = z
  .object({
    idempotencyKey,
    recipeId: recipeIdSchema,
    baseVersionId: z.uuid({ error: "Reload the page and try again" }),
    ...versionFields,
  })
  .superRefine(refineLines)
  .transform(({ idempotencyKey, recipeId, baseVersionId, ...version }) => ({
    idempotencyKey,
    recipeId,
    baseVersionId,
    version: transformVersion(version),
  }));
export type SaveRecipeVersionFormInput = z.input<typeof saveRecipeVersionSchema>;
export type SaveRecipeVersionInput = z.output<typeof saveRecipeVersionSchema>;

/** Renames or re-describes a cookie type. Not versioned (ARCH §4.7). */
export const updateCookieTypeSchema = z.object({ recipeId: recipeIdSchema, ...cookieTypeFields });
export type UpdateCookieTypeInput = z.output<typeof updateCookieTypeSchema>;

/** An image upload (D-43). The server checks the bytes again and re-encodes them. */
export const cookieTypeImageSchema = z.object({
  recipeId: recipeIdSchema,
  image: z
    .instanceof(File, { error: "Choose an image to upload" })
    .refine((file) => file.size > 0, "Choose an image to upload")
    .refine((file) => file.size <= IMAGE_MAX_BYTES, "The image must be 2 MB or smaller"),
});

export const removeCookieTypeImageSchema = z.object({ recipeId: recipeIdSchema });

export const archiveCookieTypeSchema = z.object({
  recipeId: recipeIdSchema,
  archived: z.boolean(),
});

/** Hides a version from pickers, or restores it. The current version can't be archived. */
export const archiveRecipeVersionSchema = z.object({
  versionId: z.uuid({ error: "Unknown recipe version" }),
  archived: z.boolean(),
});

/** List filters from the URL (?archived=1). Bad values fall back to defaults. */
export const cookieTypeFiltersSchema = z.object({
  archived: z
    .enum(["1"])
    .optional()
    .catch(undefined)
    .transform((value) => value === "1"),
});
