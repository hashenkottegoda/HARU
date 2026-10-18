import { z } from "zod";
import { Decimal, SCALE, parseDecimal, toDbString, type ParseDecimalOptions } from "@/lib/decimal";
import { businessDay, isIsoDay } from "@/lib/dates";
import { BASE_UNITS, inputMaxDp, toBaseQty, type InputUnit } from "@/lib/units";

// Shared by the inventory forms and the server (ARCH §3.2). Decimal fields arrive as strings
// and leave as fixed strings at the column scale, so nothing here goes through a JS float.

export const CATEGORIES = [
  "FLOUR_GRAIN",
  "DAIRY_FAT",
  "SUGAR_SWEETENER",
  "CHOCOLATE",
  "EGG",
  "FLAVOURING",
  "LEAVENING",
  "NUT_FRUIT",
  "OTHER",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<Category, string> = {
  FLOUR_GRAIN: "Flour & grain",
  DAIRY_FAT: "Dairy & fat",
  SUGAR_SWEETENER: "Sugar & sweetener",
  CHOCOLATE: "Chocolate",
  EGG: "Egg",
  FLAVOURING: "Flavouring",
  LEAVENING: "Leavening",
  NUT_FRUIT: "Nut & fruit",
  OTHER: "Other",
};

/** The largest base-unit quantity a Decimal(14,4) column holds. */
const MAX_QTY = "9999999999.9999";
/** Rs. 100 million: far above any pack or stock-count price, well inside Decimal(14,4). */
const MAX_PRICE = "100000000";
/** Rs. 100 million per kg, L or piece: stays inside Decimal(18,8) per base unit. */
const MAX_COST_PER = "100000000";
/** Grams per unit: Decimal(10,4), e.g. a 2.5 kg pumpkin = 2500. */
const MAX_GRAMS_PER_UNIT = "100000";
export const MAX_PACKS = 10_000;

const NAME_MAX = 100;

/** Trims and collapses inner whitespace, so "Brown  sugar " and "brown sugar" are the same name. */
export function normalizeName(value: string): string {
  // NFC, so "é" typed as one character or as e + accent is the same name.
  return value.normalize("NFC").trim().replace(/\s+/g, " ");
}

/**
 * The uniqueness key for ingredient names (case-insensitive, D-31). The database recomputes it
 * with Postgres' lower() (trigger), which wins where the two disagree (final σ, dotted İ).
 */
export function nameKey(name: string): string {
  return normalizeName(name).toLowerCase();
}

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} can be at most ${max} characters`)
    .optional()
    .transform((value) => (value ? value : null));

/**
 * A value the refinements above already accepted, as a fixed string at `scale`. Zod skips
 * transforms once a refinement fails, so the throw is only a guard against a broken schema.
 */
function fixed(value: string, scale: number, options?: ParseDecimalOptions): string {
  const parsed = parseDecimal(value, options);
  if (!parsed) throw new Error("A decimal that failed validation reached a transform");
  return toDbString(parsed, scale);
}

/** A required decimal string checked by parseDecimal, returned fixed at `scale`. */
function decimalString(
  messages: { required: string; invalid: string },
  scale: number,
  options: ParseDecimalOptions,
) {
  return z
    .string({ error: messages.required })
    .trim()
    .min(1, messages.required)
    .refine((value) => parseDecimal(value, options) !== null, messages.invalid)
    .transform((value) => fixed(value, scale, options));
}

const baseUnitField = z.enum(BASE_UNITS, { error: "Choose a base unit" });
const inputUnitField = z.enum(["g", "kg", "ml", "l", "piece"], { error: "Choose a unit" });

// ---------------------------------------------------------------------------
// Ingredients (M3)
// ---------------------------------------------------------------------------

export const ingredientSchema = z
  .object({
    name: z
      .string({ error: "Enter a name" })
      .transform(normalizeName)
      .pipe(
        z
          .string()
          .min(1, "Enter a name")
          .max(NAME_MAX, `Name can be at most ${NAME_MAX} characters`),
      ),
    category: z.enum(CATEGORIES, { error: "Choose a category" }),
    baseUnit: baseUnitField,
    /** Ignored for g (always 1). Defaults to 1 for ml. Required for pieces (D-02). */
    gramsPerUnit: z.string().trim().optional(),
    lowStockThreshold: z.string().trim().optional(),
    supplier: optionalText(100, "Supplier"),
    notes: optionalText(1000, "Notes"),
  })
  .superRefine((value, ctx) => {
    const grams = value.gramsPerUnit ?? "";
    if (value.baseUnit === "PIECE" && grams === "") {
      ctx.addIssue({
        code: "custom",
        path: ["gramsPerUnit"],
        message: "Enter the weight of one piece in grams (e.g. egg ≈ 50 g)",
      });
    } else if (
      value.baseUnit !== "G" &&
      grams !== "" &&
      !parseDecimal(grams, { maxDp: 4, positive: true, max: MAX_GRAMS_PER_UNIT })
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["gramsPerUnit"],
        message: "Enter a weight above 0 and up to 100,000 g, with at most 4 decimal places",
      });
    }
    const threshold = value.lowStockThreshold ?? "";
    if (threshold !== "" && !parseDecimal(threshold, { maxDp: 4, max: MAX_QTY })) {
      ctx.addIssue({
        code: "custom",
        path: ["lowStockThreshold"],
        message: "Enter 0 or more, with at most 4 decimal places",
      });
    }
  })
  .transform((value) => {
    const grams = value.baseUnit === "G" || !value.gramsPerUnit ? "1" : value.gramsPerUnit;
    return {
      name: value.name,
      category: value.category,
      baseUnit: value.baseUnit,
      gramsPerUnit: fixed(grams, SCALE.gramsPerUnit),
      lowStockThreshold: fixed(value.lowStockThreshold || "0", SCALE.qty),
      supplier: value.supplier,
      notes: value.notes,
    };
  });
export type IngredientFormInput = z.input<typeof ingredientSchema>;
export type IngredientInput = z.output<typeof ingredientSchema>;

export const ingredientIdSchema = z.uuid({ error: "Unknown ingredient" });

export const updateIngredientSchema = z.intersection(
  z.object({ ingredientId: ingredientIdSchema }),
  ingredientSchema,
);
export type UpdateIngredientInput = z.output<typeof updateIngredientSchema>;

export const archiveIngredientSchema = z.object({
  ingredientId: ingredientIdSchema,
  archived: z.boolean(),
});

/** List filters from the URL (?q=&category=&archived=1). Bad values fall back to defaults. */
export const ingredientFiltersSchema = z.object({
  q: z.string().trim().max(NAME_MAX).optional().catch(undefined),
  category: z.enum(CATEGORIES).optional().catch(undefined),
  archived: z
    .enum(["1"])
    .optional()
    .catch(undefined)
    .transform((value) => value === "1"),
});
export type IngredientFilters = z.output<typeof ingredientFiltersSchema>;

// ---------------------------------------------------------------------------
// Quantities typed in kg/L are converted to the base unit here (ARCH §4.2).
// ---------------------------------------------------------------------------

/**
 * A quantity typed in `unit`, converted to the base unit as a 4 dp string. Null when invalid:
 * not a plain number, too many decimal places for the unit, not above 0, or too large.
 */
export function baseQtyFromInput(value: string, unit: InputUnit): string | null {
  const parsed = parseDecimal(value, { maxDp: inputMaxDp(unit), positive: true });
  if (!parsed) return null;
  const base = toBaseQty(parsed, unit);
  if (base.decimalPlaces() > SCALE.qty || base.gt(MAX_QTY)) return null;
  // Pieces are counted whole in packs and stock changes.
  if (unit === "piece" && !base.isInteger()) return null;
  return toDbString(base, SCALE.qty);
}

/** baseQtyFromInput for a value checkQty already accepted (see `fixed`). */
function validatedQty(value: string, unit: InputUnit): string {
  const qty = baseQtyFromInput(value, unit);
  if (qty === null) throw new Error("A quantity that failed validation reached a transform");
  return qty;
}

const qtyMessage = (unit: string) =>
  unit === "piece"
    ? "Enter a whole number of pieces above 0"
    : unit === "kg" || unit === "l"
      ? "Enter an amount above 0 (at most 7 decimal places)"
      : "Enter an amount above 0 (at most 4 decimal places)";

/** Adds an issue when `value` isn't a valid quantity in `unit`. */
function checkQty(ctx: z.RefinementCtx, path: string, value: string, unit: InputUnit) {
  if (value === "") {
    ctx.addIssue({ code: "custom", path: [path], message: "Enter a quantity" });
  } else if (baseQtyFromInput(value, unit) === null) {
    ctx.addIssue({ code: "custom", path: [path], message: qtyMessage(unit) });
  }
}

/** "1100.0000" → "1100.00": a stored price as a form field shows it (prices take 2 dp). */
export function toInputMoney(stored: string | null): string {
  return stored ? new Decimal(stored).toFixed(2) : "";
}

const moneyString = (required: string) =>
  decimalString(
    { required, invalid: "Enter an amount above Rs. 0, with at most 2 decimal places" },
    SCALE.money,
    { maxDp: 2, positive: true, max: MAX_PRICE },
  );

// ---------------------------------------------------------------------------
// Purchase options (M3)
// ---------------------------------------------------------------------------

const optionFields = {
  label: z
    .string()
    .trim()
    .max(60, "Label can be at most 60 characters")
    .optional()
    .transform((value) => value ?? ""),
  packSize: z.string({ error: "Enter a pack size" }).trim(),
  packUnit: inputUnitField,
  /** Optional: the latest known price per pack. */
  latestPrice: z.string().trim().optional(),
};

function refineOption(
  value: { packSize: string; packUnit: InputUnit; latestPrice?: string },
  ctx: z.RefinementCtx,
) {
  checkQty(ctx, "packSize", value.packSize, value.packUnit);
  if (
    value.latestPrice &&
    !parseDecimal(value.latestPrice, { maxDp: 2, positive: true, max: MAX_PRICE })
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["latestPrice"],
      message: "Enter an amount above Rs. 0, with at most 2 decimal places",
    });
  }
}

function transformOption<T extends { packSize: string; packUnit: InputUnit; latestPrice?: string }>(
  value: T,
) {
  const { packSize, latestPrice, ...rest } = value;
  return {
    ...rest,
    /** In the ingredient's base unit; the service checks the unit matches it. */
    packSize: validatedQty(packSize, value.packUnit),
    latestPrice: latestPrice ? fixed(latestPrice, SCALE.money, { maxDp: 2 }) : null,
  };
}

export const addPurchaseOptionSchema = z
  .object({ ingredientId: ingredientIdSchema, ...optionFields })
  .superRefine(refineOption)
  .transform(transformOption);
export type PurchaseOptionFormInput = z.input<typeof addPurchaseOptionSchema>;
export type AddPurchaseOptionInput = z.output<typeof addPurchaseOptionSchema>;

export const updatePurchaseOptionSchema = z
  .object({ optionId: z.uuid({ error: "Unknown pack size" }), ...optionFields })
  .superRefine(refineOption)
  .transform(transformOption);
export type UpdatePurchaseOptionInput = z.output<typeof updatePurchaseOptionSchema>;

export const archivePurchaseOptionSchema = z.object({
  optionId: z.uuid({ error: "Unknown pack size" }),
  archived: z.boolean(),
});

// ---------------------------------------------------------------------------
// Purchases (M4)
// ---------------------------------------------------------------------------

const idempotencyKey = z.uuid({ error: "Reload the page and try again" });

const purchasedOn = z
  .string({ error: "Enter the purchase date" })
  .trim()
  .refine(isIsoDay, "Enter a valid date")
  .refine((day) => day <= businessDay(new Date()), "The purchase date can't be in the future")
  .refine((day) => day >= "2000-01-01", "Enter a date from 2000 onwards");

export const recordPurchaseSchema = z
  .object({
    idempotencyKey,
    ingredientId: ingredientIdSchema,
    /** A saved pack size, or "new" to type one in. */
    purchaseOptionId: z.union([z.uuid(), z.literal("new")], { error: "Choose a pack size" }),
    newPackSize: z.string().trim().optional(),
    newPackUnit: inputUnitField.optional(),
    newPackLabel: z.string().trim().max(60, "Label can be at most 60 characters").optional(),
    saveAsOption: z.boolean().optional(),
    packs: z
      .string({ error: "Enter the number of packs" })
      .trim()
      .regex(/^\d{1,5}$/, "Enter a whole number of packs")
      .transform((value) => +value)
      .refine(
        (value) => value >= 1 && value <= MAX_PACKS,
        `Enter between 1 and ${MAX_PACKS.toLocaleString("en-LK")} packs`,
      ),
    pricePerPack: moneyString("Enter the price per pack"),
    /** Required when the price differs from the pack size's latest price (plan §5.B). */
    confirmPriceChange: z.boolean().optional(),
    purchasedOn,
    supplier: optionalText(100, "Supplier"),
    notes: optionalText(1000, "Notes"),
  })
  .superRefine((value, ctx) => {
    if (value.purchaseOptionId !== "new") return;
    if (!value.newPackUnit) {
      ctx.addIssue({ code: "custom", path: ["newPackUnit"], message: "Choose a unit" });
      return;
    }
    checkQty(ctx, "newPackSize", value.newPackSize ?? "", value.newPackUnit);
  })
  .transform((value) => {
    const isNew = value.purchaseOptionId === "new";
    return {
      idempotencyKey: value.idempotencyKey,
      ingredientId: value.ingredientId,
      purchaseOptionId: isNew ? null : value.purchaseOptionId,
      newPack:
        isNew && value.newPackUnit
          ? {
              packSize: validatedQty(value.newPackSize ?? "", value.newPackUnit),
              packUnit: value.newPackUnit,
              label: value.newPackLabel ?? "",
              saveAsOption: value.saveAsOption ?? false,
            }
          : null,
      packs: value.packs,
      pricePerPack: value.pricePerPack,
      confirmPriceChange: value.confirmPriceChange ?? false,
      purchasedOn: value.purchasedOn,
      supplier: value.supplier,
      notes: value.notes,
    };
  });
export type PurchaseFormInput = z.input<typeof recordPurchaseSchema>;
export type RecordPurchaseInput = z.output<typeof recordPurchaseSchema>;

export const reversePurchaseSchema = z.object({
  purchaseId: z.uuid({ error: "Unknown purchase" }),
  reason: z
    .string({ error: "Enter a reason" })
    .trim()
    .min(1, "Enter a reason")
    .max(200, "Reason can be at most 200 characters"),
});
export type ReversePurchaseInput = z.output<typeof reversePurchaseSchema>;

// ---------------------------------------------------------------------------
// Opening stock, adjustments and waste (M4)
// ---------------------------------------------------------------------------

export const STOCK_CHANGE_KINDS = ["OPENING", "ADJUSTMENT_IN", "ADJUSTMENT_OUT", "WASTE"] as const;
export type StockChangeKind = (typeof STOCK_CHANGE_KINDS)[number];

export const STOCK_CHANGE_LABEL: Record<StockChangeKind, string> = {
  OPENING: "Set opening stock",
  ADJUSTMENT_IN: "Add stock (count found extra)",
  ADJUSTMENT_OUT: "Remove stock (count found less)",
  WASTE: "Record waste",
};

export const stockChangeSchema = z
  .object({
    idempotencyKey,
    ingredientId: ingredientIdSchema,
    kind: z.enum(STOCK_CHANGE_KINDS, { error: "Choose what happened" }),
    qty: z.string({ error: "Enter a quantity" }).trim(),
    unit: inputUnitField,
    /**
     * For stock coming in: Rs per kg (g ingredients), per L (ml) or per piece, as people price
     * things. Required for opening stock. Left empty, a positive adjustment uses the current WAC
     * (or the latest price) on the server.
     */
    costPer: z.string().trim().optional(),
    reason: z.string().trim().max(200, "Reason can be at most 200 characters").optional(),
  })
  .superRefine((value, ctx) => {
    checkQty(ctx, "qty", value.qty, value.unit);
    const incoming = value.kind === "OPENING" || value.kind === "ADJUSTMENT_IN";
    if (value.kind === "OPENING" && !value.costPer) {
      ctx.addIssue({ code: "custom", path: ["costPer"], message: "Enter the cost" });
    }
    if (incoming && value.costPer && !parseDecimal(value.costPer, { max: MAX_COST_PER })) {
      ctx.addIssue({
        code: "custom",
        path: ["costPer"],
        message: "Enter Rs. 0 or more, with at most 4 decimal places",
      });
    }
    if (value.kind !== "OPENING" && !value.reason) {
      ctx.addIssue({ code: "custom", path: ["reason"], message: "Enter a reason" });
    }
  })
  .transform((value) => {
    const incoming = value.kind === "OPENING" || value.kind === "ADJUSTMENT_IN";
    return {
      idempotencyKey: value.idempotencyKey,
      ingredientId: value.ingredientId,
      kind: value.kind,
      unit: value.unit,
      qty: validatedQty(value.qty, value.unit),
      /** Rs per base unit (8 dp), the ledger's unit. */
      unitCost: incoming && value.costPer ? costPerBaseUnit(value.costPer, value.unit) : null,
      reason: value.reason || null,
    };
  });
export type StockChangeFormInput = z.input<typeof stockChangeSchema>;

/** What a cost is typed per, for a quantity typed in `unit`: kg, L or piece. */
export function costPerLabel(unit: InputUnit): "kg" | "L" | "piece" {
  return unit === "g" || unit === "kg" ? "kg" : unit === "ml" || unit === "l" ? "L" : "piece";
}

/** Rs per kg / L / piece → Rs per base unit (g, ml, piece), as an 8 dp string. */
function costPerBaseUnit(costPer: string, unit: InputUnit): string {
  const perBase = (parseDecimal(costPer) ?? fail()).div(costPerLabel(unit) === "piece" ? 1 : 1000);
  return toDbString(perBase, SCALE.unitCost);
}

function fail(): never {
  throw new Error("A cost that failed validation reached a transform");
}
export type StockChangeInput = z.output<typeof stockChangeSchema>;

// ---------------------------------------------------------------------------
// Ledger filters (M4)
// ---------------------------------------------------------------------------

export const MOVEMENT_TYPES = [
  "PURCHASE",
  "BAKING_CONSUMPTION",
  "WASTE",
  "ADJUSTMENT_IN",
  "ADJUSTMENT_OUT",
  "OPENING",
  "REVERSAL",
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  PURCHASE: "Purchase",
  BAKING_CONSUMPTION: "Baking",
  WASTE: "Waste",
  ADJUSTMENT_IN: "Adjustment in",
  ADJUSTMENT_OUT: "Adjustment out",
  OPENING: "Opening stock",
  REVERSAL: "Reversal",
};

const day = z.string().refine(isIsoDay).optional().catch(undefined);

export const movementFiltersSchema = z.object({
  type: z.enum(MOVEMENT_TYPES).optional().catch(undefined),
  from: day,
  to: day,
  page: z.coerce.number().int().min(1).max(100_000).catch(1).default(1),
});
export type MovementFilters = z.output<typeof movementFiltersSchema>;
