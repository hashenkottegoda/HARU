import "server-only";
import { Prisma } from "@haru/db";
import { db } from "@/lib/db";
import { fail, ok, type ActionResult } from "@haru/domain/action-result";
import {
  Decimal,
  SCALE,
  roundTo,
  toDbString,
  type Decimal as DecimalValue,
} from "@haru/domain/decimal";
import { dayToDate } from "@/lib/dates";
import { DomainError, catchDomainError } from "@haru/domain/domain-error";
import { formatLKR } from "@haru/domain/money";
import { formatQty, isInputUnitFor, type BaseUnit } from "@/lib/units";
import {
  nameKey,
  type AddPurchaseOptionInput,
  type IngredientInput,
  type RecordPurchaseInput,
  type ReversePurchaseInput,
  type StockChangeInput,
  type UpdatePurchaseOptionInput,
} from "./schemas";
import {
  applyIncoming,
  applyOutgoing,
  applyOutgoingAtCost,
  estimateUnitCost,
  purchaseTotals,
  type StockChange,
  type StockState,
} from "./stock.calc";

// The only module that writes ingredients' stock and the stock_movements ledger (CLAUDE.md).
// Every stock change locks the ingredient rows, recomputes with stock.calc.ts under the lock,
// and writes the movement and the new stock in the same transaction (ARCH §6.1).

type Tx = Prisma.TransactionClient;

const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;
/** The largest value a Decimal(14,4) column holds. */
const MAX_COLUMN = new Decimal("9999999999.9999");

const dec = (value: Prisma.Decimal | string) => new Decimal(value.toString());

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

// ---------------------------------------------------------------------------
// Ingredients (M3)
// ---------------------------------------------------------------------------

const DUPLICATE_NAME = "An ingredient with this name already exists.";

function duplicateName(): ActionResult<never> {
  return fail("DUPLICATE_NAME", DUPLICATE_NAME, { name: [DUPLICATE_NAME] });
}

export async function createIngredient(
  input: IngredientInput,
  adminId: string,
): Promise<ActionResult<{ ingredientId: string }>> {
  try {
    const ingredient = await db.ingredient.create({
      data: { ...input, nameKey: nameKey(input.name), createdById: adminId },
      select: { id: true },
    });
    return ok({ ingredientId: ingredient.id });
  } catch (error) {
    if (isUniqueViolation(error)) return duplicateName();
    throw error;
  }
}

/**
 * Updates an ingredient's definition. Stock and WAC are never edited here. The base unit is
 * locked once any stock movement exists, and while saved pack sizes are in the old unit.
 */
export async function updateIngredient(
  ingredientId: string,
  input: IngredientInput,
): Promise<ActionResult<{ ingredientId: string }>> {
  try {
    return await catchDomainError(() =>
      db.$transaction(async (tx) => {
        const [current] = await lockIngredients(tx, [ingredientId]);
        if (!current) throw notFound();
        if (current.baseUnit !== input.baseUnit) {
          const movements = await tx.stockMovement.count({ where: { ingredientId } });
          if (movements > 0) {
            const message = "The base unit can't change once stock has been recorded.";
            throw new DomainError("BASE_UNIT_LOCKED", message, { baseUnit: [message] });
          }
          // Recipe lines are in the base unit too (D-37). Recipes save under a share lock on
          // these rows (lockIngredientsForRecipe), so this count can't miss one being saved.
          const recipeLines = await tx.recipeIngredient.count({ where: { ingredientId } });
          if (recipeLines > 0) {
            const message = "The base unit can't change once a recipe uses this ingredient.";
            throw new DomainError("BASE_UNIT_LOCKED", message, { baseUnit: [message] });
          }
          const options = await tx.purchaseOption.count({
            where: { ingredientId, archivedAt: null },
          });
          if (options > 0) {
            const message =
              "Archive this ingredient's pack sizes before changing the base unit: their sizes are in the current unit.";
            throw new DomainError("BASE_UNIT_HAS_OPTIONS", message, { baseUnit: [message] });
          }
          // Archived pack sizes are in the old unit too. Nothing references them yet (purchases
          // only exist with movements), so they go, and can't be restored into the wrong unit.
          await tx.purchaseOption.deleteMany({ where: { ingredientId } });
        }
        await tx.ingredient.update({
          where: { id: ingredientId },
          data: { ...input, nameKey: nameKey(input.name) },
        });
        return ok({ ingredientId });
      }, TX_OPTIONS),
    );
  } catch (error) {
    if (isUniqueViolation(error)) return duplicateName();
    throw error;
  }
}

/** Archives (hides) or restores an ingredient. Ingredients are never deleted (ARCH §5.2). */
export async function setIngredientArchived(
  ingredientId: string,
  archived: boolean,
): Promise<ActionResult<{ ingredientId: string }>> {
  const { count } = await db.ingredient.updateMany({
    where: { id: ingredientId },
    data: { archivedAt: archived ? new Date() : null },
  });
  return count === 0 ? notFound().toResult() : ok({ ingredientId });
}

// ---------------------------------------------------------------------------
// Purchase options (M3)
// ---------------------------------------------------------------------------

function duplicateOption(field: string): DomainError {
  const message = "This ingredient already has a pack size with this size and label.";
  return new DomainError("DUPLICATE_OPTION", message, { [field]: [message] });
}

function checkPackUnit(baseUnit: BaseUnit, unit: string, field: string) {
  if (!isInputUnitFor(baseUnit, unit)) {
    const message = "Choose a unit that matches the ingredient's base unit.";
    throw new DomainError("UNIT_MISMATCH", message, { [field]: [message] });
  }
}

export async function addPurchaseOption(
  input: AddPurchaseOptionInput,
  adminId: string,
): Promise<ActionResult<{ optionId: string }>> {
  return catchDomainError(async () => {
    const ingredient = await db.ingredient.findUnique({
      where: { id: input.ingredientId },
      select: { baseUnit: true, archivedAt: true },
    });
    if (!ingredient) throw notFound();
    if (ingredient.archivedAt) throw archivedIngredient();
    checkPackUnit(ingredient.baseUnit, input.packUnit, "packUnit");
    try {
      const option = await db.purchaseOption.create({
        data: {
          ingredientId: input.ingredientId,
          label: input.label,
          packSize: input.packSize,
          latestPrice: input.latestPrice,
          latestPriceAt: input.latestPrice ? new Date() : null,
          createdById: adminId,
        },
        select: { id: true },
      });
      return ok({ optionId: option.id });
    } catch (error) {
      if (isUniqueViolation(error)) throw duplicateOption("packSize");
      throw error;
    }
  });
}

/**
 * Edits a saved pack size. Past purchases keep their own pack size and price, so this never
 * changes history. Setting a different latest price records when it changed.
 */
export async function updatePurchaseOption(
  input: UpdatePurchaseOptionInput,
): Promise<ActionResult<{ optionId: string; ingredientId: string }>> {
  return catchDomainError(async () => {
    const option = await db.purchaseOption.findUnique({
      where: { id: input.optionId },
      select: {
        ingredientId: true,
        latestPrice: true,
        archivedAt: true,
        ingredient: { select: { baseUnit: true } },
      },
    });
    if (!option) throw unknownOption("packSize");
    if (option.archivedAt) {
      throw new DomainError("ARCHIVED", "This pack size is archived. Restore it first.");
    }
    checkPackUnit(option.ingredient.baseUnit, input.packUnit, "packUnit");
    const priceChanged =
      input.latestPrice === null
        ? option.latestPrice !== null
        : option.latestPrice === null || !dec(option.latestPrice).eq(input.latestPrice);
    try {
      await db.purchaseOption.update({
        where: { id: input.optionId },
        data: {
          label: input.label,
          packSize: input.packSize,
          ...(priceChanged && {
            latestPrice: input.latestPrice,
            latestPriceAt: input.latestPrice ? new Date() : null,
          }),
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw duplicateOption("packSize");
      throw error;
    }
    return ok({ optionId: input.optionId, ingredientId: option.ingredientId });
  });
}

export async function setPurchaseOptionArchived(
  optionId: string,
  archived: boolean,
): Promise<ActionResult<{ optionId: string; ingredientId: string }>> {
  const option = await db.purchaseOption.findUnique({
    where: { id: optionId },
    select: { ingredientId: true },
  });
  if (!option) return unknownOption("optionId").toResult();
  await db.purchaseOption.update({
    where: { id: optionId },
    data: { archivedAt: archived ? new Date() : null },
  });
  return ok({ optionId, ingredientId: option.ingredientId });
}

// ---------------------------------------------------------------------------
// Locking and writing movements (M4, ARCH §6.1)
// ---------------------------------------------------------------------------

type LockedIngredient = StockState & {
  id: string;
  baseUnit: BaseUnit;
  archived: boolean;
};

/**
 * Locks ingredient rows FOR UPDATE in ascending id order (so two transactions can't deadlock)
 * and returns their current stock, read under the lock.
 */
async function lockIngredients(tx: Tx, ids: readonly string[]): Promise<LockedIngredient[]> {
  const unique = [...new Set(ids)];
  const rows = await tx.$queryRaw<
    {
      id: string;
      base_unit: BaseUnit;
      stock_qty: string;
      avg_unit_cost: string | null;
      archived: boolean;
    }[]
  >`
    SELECT id, base_unit::text AS base_unit, stock_qty::text AS stock_qty,
           avg_unit_cost::text AS avg_unit_cost, archived_at IS NOT NULL AS archived
      FROM ingredients
     WHERE id = ANY(${unique}::text[])
     ORDER BY id COLLATE "C"
       FOR UPDATE`;
  return rows.map((row) => ({
    id: row.id,
    baseUnit: row.base_unit,
    stockQty: dec(row.stock_qty),
    avgUnitCost: row.avg_unit_cost === null ? null : dec(row.avg_unit_cost),
    archived: row.archived,
  }));
}

export type RecipeIngredientState = {
  id: string;
  name: string;
  baseUnit: BaseUnit;
  gramsPerUnit: DecimalValue;
  archived: boolean;
};

/**
 * For recipes/service.ts: locks ingredient rows FOR SHARE, in id order, inside the caller's
 * transaction while it saves recipe lines. A base-unit change or archive waits until the
 * recipe is saved, so lines are always checked against the unit they are stored in (D-37).
 */
export async function lockIngredientsForRecipe(
  tx: Tx,
  ids: readonly string[],
): Promise<RecipeIngredientState[]> {
  const unique = [...new Set(ids)];
  const rows = await tx.$queryRaw<
    {
      id: string;
      name: string;
      base_unit: BaseUnit;
      grams_per_unit: string;
      archived: boolean;
    }[]
  >`
    SELECT id, name, base_unit::text AS base_unit, grams_per_unit::text AS grams_per_unit,
           archived_at IS NOT NULL AS archived
      FROM ingredients
     WHERE id = ANY(${unique}::text[])
     ORDER BY id COLLATE "C"
       FOR SHARE`;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    baseUnit: row.base_unit,
    gramsPerUnit: dec(row.grams_per_unit),
    archived: row.archived,
  }));
}

type MovementMeta = {
  type: Prisma.StockMovementCreateInput["type"];
  sourceType: Prisma.StockMovementCreateInput["sourceType"];
  sourceId?: string | null;
  reversesMovementId?: string | null;
  reason?: string | null;
  idempotencyKey: string;
  adminId: string;
};

/** Writes one ledger row and the ingredient's new stock and WAC, from the same snapshot. */
async function writeMovement(
  tx: Tx,
  ingredient: LockedIngredient,
  change: StockChange,
  meta: MovementMeta,
): Promise<{ id: string }> {
  if (change.stockAfter.gt(MAX_COLUMN) || change.valueDelta.abs().gt(MAX_COLUMN)) {
    throw new DomainError("TOO_LARGE", "That quantity or amount is too large to record.");
  }
  const movement = await tx.stockMovement.create({
    data: {
      ingredientId: ingredient.id,
      type: meta.type,
      qtyDelta: toDbString(change.qtyDelta, SCALE.qty),
      unitCost: toDbString(change.unitCost, SCALE.unitCost),
      valueDelta: toDbString(change.valueDelta, SCALE.money),
      stockAfter: toDbString(change.stockAfter, SCALE.qty),
      avgUnitCostAfter: toDbString(change.avgUnitCostAfter, SCALE.unitCost),
      sourceType: meta.sourceType,
      sourceId: meta.sourceId ?? null,
      reversesMovementId: meta.reversesMovementId ?? null,
      reason: meta.reason ?? null,
      idempotencyKey: meta.idempotencyKey,
      createdById: meta.adminId,
    },
    select: { id: true },
  });
  await tx.ingredient.update({
    where: { id: ingredient.id },
    data: {
      stockQty: toDbString(change.stockAfter, SCALE.qty),
      avgUnitCost: toDbString(change.avgUnitCostAfter, SCALE.unitCost),
    },
  });
  // Later writes in the same transaction see the new state.
  ingredient.stockQty = change.stockAfter;
  ingredient.avgUnitCost = change.avgUnitCostAfter;
  return movement;
}

function notFound(): DomainError {
  return new DomainError("NOT_FOUND", "This ingredient no longer exists.");
}

function archivedIngredient(): DomainError {
  return new DomainError("ARCHIVED", "This ingredient is archived. Restore it first.");
}

function unknownOption(field: string): DomainError {
  const message = "This pack size no longer exists. Reload the page and choose again.";
  return new DomainError("UNKNOWN_OPTION", message, { [field]: [message] });
}

function shortMessage(ingredient: LockedIngredient): string {
  return `Only ${formatQty(ingredient.stockQty, ingredient.baseUnit)} in stock. Stock can't go below 0.`;
}

// ---------------------------------------------------------------------------
// Purchases (M4)
// ---------------------------------------------------------------------------

type PurchaseResult = { purchaseId: string; ingredientId: string };

async function purchaseByKey(idempotencyKey: string) {
  return db.ingredientPurchase.findUnique({
    where: { idempotencyKey },
    select: { id: true, ingredientId: true },
  });
}

function replayed(
  existing: { id: string; ingredientId: string },
  ingredientId: string,
): ActionResult<PurchaseResult> {
  // The same key for a different ingredient is a client bug, never a silent success.
  if (existing.ingredientId !== ingredientId) {
    return fail("IDEMPOTENCY_CONFLICT", "Reload the page and try again.");
  }
  return ok({ purchaseId: existing.id, ingredientId });
}

/**
 * Records a purchase of `packs` packs (plan §5.B, ARCH §4.3). The purchase keeps its own pack
 * size and price; a price that differs from the option's latest price must be confirmed, and
 * only then becomes the option's latest price. Submitting the same idempotency key again
 * returns the first purchase instead of recording a second one.
 */
export async function recordPurchase(
  input: RecordPurchaseInput,
  adminId: string,
): Promise<ActionResult<PurchaseResult>> {
  const existing = await purchaseByKey(input.idempotencyKey);
  if (existing) return replayed(existing, input.ingredientId);
  try {
    return await catchDomainError(() =>
      db.$transaction((tx) => writePurchase(tx, input, adminId), TX_OPTIONS),
    );
  } catch (error) {
    // A parallel submit with the same key won the race: answer with its purchase.
    if (isUniqueViolation(error)) {
      const winner = await purchaseByKey(input.idempotencyKey);
      if (winner) return replayed(winner, input.ingredientId);
      // Another unique key (a pack size saved at the same moment): report it plainly.
      return duplicateOption("newPackSize").toResult();
    }
    throw error;
  }
}

async function writePurchase(
  tx: Tx,
  input: RecordPurchaseInput,
  adminId: string,
): Promise<ActionResult<PurchaseResult>> {
  const [ingredient] = await lockIngredients(tx, [input.ingredientId]);
  if (!ingredient) throw notFound();
  if (ingredient.archived) throw archivedIngredient();

  const price = new Decimal(input.pricePerPack);
  const now = new Date();
  let packSize: DecimalValue;
  let optionId: string | null = null;
  let packLabel = "";
  let priceChanged = false;

  if (input.purchaseOptionId) {
    const option = await tx.purchaseOption.findFirst({
      where: { id: input.purchaseOptionId, ingredientId: ingredient.id, archivedAt: null },
      select: { id: true, label: true, packSize: true, latestPrice: true },
    });
    if (!option) throw unknownOption("purchaseOptionId");
    packSize = dec(option.packSize);
    packLabel = option.label;
    // Defence in depth: a pack of pieces is a whole number of pieces.
    if (ingredient.baseUnit === "PIECE" && !packSize.isInteger())
      throw unknownOption("purchaseOptionId");
    optionId = option.id;
    if (option.latestPrice !== null && !dec(option.latestPrice).eq(price)) {
      priceChanged = true;
      if (!input.confirmPriceChange) {
        const message = `The price changed from ${formatLKR(dec(option.latestPrice))} to ${formatLKR(price)}. Tick the box to confirm the new price.`;
        throw new DomainError("PRICE_CHANGE_UNCONFIRMED", message, {
          confirmPriceChange: [message],
        });
      }
    }
    if (priceChanged || option.latestPrice === null) {
      await tx.purchaseOption.update({
        where: { id: option.id },
        data: { latestPrice: input.pricePerPack, latestPriceAt: now },
      });
    }
  } else if (input.newPack) {
    checkPackUnit(ingredient.baseUnit, input.newPack.packUnit, "newPackUnit");
    packSize = new Decimal(input.newPack.packSize);
    packLabel = input.newPack.label;
    if (input.newPack.saveAsOption) {
      const duplicate = await tx.purchaseOption.findFirst({
        where: {
          ingredientId: ingredient.id,
          packSize: input.newPack.packSize,
          label: input.newPack.label,
        },
        select: { id: true },
      });
      if (duplicate) throw duplicateOption("newPackSize");
      const option = await tx.purchaseOption.create({
        data: {
          ingredientId: ingredient.id,
          label: input.newPack.label,
          packSize: input.newPack.packSize,
          latestPrice: input.pricePerPack,
          latestPriceAt: now,
          createdById: adminId,
        },
        select: { id: true },
      });
      optionId = option.id;
    }
  } else {
    throw new DomainError("VALIDATION", "Choose a pack size.", {
      purchaseOptionId: ["Choose a pack size"],
    });
  }

  const totals = purchaseTotals({ packs: input.packs, packSize, pricePerPack: price });
  if (totals.qty.gt(MAX_COLUMN) || totals.total.gt(MAX_COLUMN)) {
    throw new DomainError("TOO_LARGE", "That purchase is too large to record.", {
      packs: ["Enter fewer packs"],
    });
  }
  const change = applyIncoming(ingredient, { qty: totals.qty, totalCost: totals.total });
  const purchase = await tx.ingredientPurchase.create({
    data: {
      ingredientId: ingredient.id,
      purchaseOptionId: optionId,
      purchasedOn: dayToDate(input.purchasedOn),
      packSize: toDbString(packSize, SCALE.qty),
      packLabel,
      packs: input.packs,
      pricePerPack: input.pricePerPack,
      totalCost: toDbString(totals.total, SCALE.money),
      baseQty: toDbString(totals.qty, SCALE.qty),
      priceChanged,
      supplier: input.supplier,
      notes: input.notes,
      idempotencyKey: input.idempotencyKey,
      createdById: adminId,
    },
    select: { id: true },
  });
  await writeMovement(tx, ingredient, change, {
    type: "PURCHASE",
    sourceType: "PURCHASE",
    sourceId: purchase.id,
    idempotencyKey: `purchase:${purchase.id}`,
    adminId,
  });
  return ok({ purchaseId: purchase.id, ingredientId: ingredient.id });
}

/**
 * Reverses a purchase (ARCH §6.3): an outgoing REVERSAL at the price paid, only while the
 * stock still holds the purchased quantity. Past WACs are not recomputed (D-09).
 */
export async function reversePurchase(
  input: ReversePurchaseInput,
  adminId: string,
): Promise<ActionResult<{ movementId: string; ingredientId: string }>> {
  const alreadyReversed = () =>
    fail("ALREADY_REVERSED", "This purchase has already been reversed.");
  try {
    return await catchDomainError(() =>
      db.$transaction(async (tx) => {
        const purchase = await tx.ingredientPurchase.findUnique({
          where: { id: input.purchaseId },
          select: { id: true, ingredientId: true, baseQty: true },
        });
        if (!purchase) throw new DomainError("NOT_FOUND", "This purchase no longer exists.");
        const [ingredient] = await lockIngredients(tx, [purchase.ingredientId]);
        if (!ingredient) throw notFound();
        const original = await tx.stockMovement.findUniqueOrThrow({
          where: { idempotencyKey: `purchase:${purchase.id}` },
          select: { id: true, unitCost: true, reversedBy: { select: { id: true } } },
        });
        if (original.reversedBy) return alreadyReversed();
        const result = applyOutgoingAtCost(ingredient, {
          qty: dec(purchase.baseQty),
          unitCost: dec(original.unitCost),
        });
        if (!result.ok) {
          throw new DomainError(
            result.code,
            result.code === "VALUE_BELOW_ZERO"
              ? "This purchase can't be reversed: the stock left is worth less than the purchase. Record an adjustment instead."
              : `This purchase can't be reversed: ${shortMessage(ingredient)}`,
          );
        }
        const movement = await writeMovement(tx, ingredient, result.change, {
          type: "REVERSAL",
          sourceType: "PURCHASE",
          sourceId: purchase.id,
          reversesMovementId: original.id,
          reason: input.reason,
          idempotencyKey: `reverse:${original.id}`,
          adminId,
        });
        return ok({ movementId: movement.id, ingredientId: ingredient.id });
      }, TX_OPTIONS),
    );
  } catch (error) {
    // Two reversals at once: the unique reverses_movement_id lets only one through.
    if (isUniqueViolation(error)) return alreadyReversed();
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Opening stock, adjustments and waste (M4)
// ---------------------------------------------------------------------------

type StockChangeResult = { movementId: string; ingredientId: string };

async function movementByKey(idempotencyKey: string) {
  return db.stockMovement.findUnique({
    where: { idempotencyKey },
    select: { id: true, ingredientId: true },
  });
}

function replayedMovement(
  existing: { id: string; ingredientId: string },
  ingredientId: string,
): ActionResult<StockChangeResult> {
  if (existing.ingredientId !== ingredientId) {
    return fail("IDEMPOTENCY_CONFLICT", "Reload the page and try again.");
  }
  return ok({ movementId: existing.id, ingredientId });
}

/** Opening stock, a counted adjustment in or out, or waste. A reason is kept for each. */
export async function recordStockChange(
  input: StockChangeInput,
  adminId: string,
): Promise<ActionResult<StockChangeResult>> {
  const key = `manual:${input.idempotencyKey}`;
  const existing = await movementByKey(key);
  if (existing) return replayedMovement(existing, input.ingredientId);
  try {
    return await catchDomainError(() =>
      db.$transaction(async (tx) => {
        const [ingredient] = await lockIngredients(tx, [input.ingredientId]);
        if (!ingredient) throw notFound();
        if (ingredient.archived) throw archivedIngredient();
        checkPackUnit(ingredient.baseUnit, input.unit, "unit");
        const qty = new Decimal(input.qty);
        const change = await stockChangeFor(tx, ingredient, input, qty);
        const movement = await writeMovement(tx, ingredient, change, {
          type: input.kind,
          sourceType: "MANUAL",
          reason: input.reason ?? (input.kind === "OPENING" ? "Opening stock" : null),
          idempotencyKey: key,
          adminId,
        });
        return ok({ movementId: movement.id, ingredientId: ingredient.id });
      }, TX_OPTIONS),
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      const winner = await movementByKey(key);
      if (winner) return replayedMovement(winner, input.ingredientId);
    }
    throw error;
  }
}

async function stockChangeFor(
  tx: Tx,
  ingredient: LockedIngredient,
  input: StockChangeInput,
  qty: DecimalValue,
): Promise<StockChange> {
  switch (input.kind) {
    case "OPENING": {
      const movements = await tx.stockMovement.count({ where: { ingredientId: ingredient.id } });
      if (movements > 0) {
        throw new DomainError(
          "OPENING_NOT_ALLOWED",
          "Opening stock can only be set before any other stock is recorded. Use an adjustment instead.",
        );
      }
      return incomingAt(ingredient, qty, new Decimal(input.unitCost ?? "0"));
    }
    case "ADJUSTMENT_IN": {
      const unitCost = input.unitCost
        ? new Decimal(input.unitCost)
        : await defaultUnitCost(tx, ingredient);
      if (unitCost === null) {
        const message = "No price is known for this ingredient yet. Enter the cost per unit.";
        throw new DomainError("NO_UNIT_COST", message, { unitCost: [message] });
      }
      return incomingAt(ingredient, qty, unitCost);
    }
    case "ADJUSTMENT_OUT":
    case "WASTE": {
      const result = applyOutgoing(ingredient, qty);
      if (result.ok) return result.change;
      if (result.code === "INSUFFICIENT_STOCK") {
        const message = shortMessage(ingredient);
        throw new DomainError("INSUFFICIENT_STOCK", message, { qty: [message] });
      }
      throw new DomainError(
        result.code,
        "This ingredient has no cost yet, so stock can't be taken out.",
      );
    }
  }
}

function incomingAt(ingredient: LockedIngredient, qty: DecimalValue, unitCost: DecimalValue) {
  return applyIncoming(ingredient, { qty, totalCost: qty.times(unitCost) });
}

/** A positive adjustment defaults to the WAC, else the cheapest latest price (ARCH §4.5). */
async function defaultUnitCost(tx: Tx, ingredient: LockedIngredient): Promise<DecimalValue | null> {
  const options = await tx.purchaseOption.findMany({
    where: { ingredientId: ingredient.id, archivedAt: null },
    select: { packSize: true, latestPrice: true },
  });
  return estimateUnitCost({
    avgUnitCost: ingredient.avgUnitCost,
    options: options.map((option) => ({
      packSize: dec(option.packSize),
      latestPrice: option.latestPrice === null ? null : dec(option.latestPrice),
    })),
  }).value;
}

// ---------------------------------------------------------------------------
// For baking (M8): called inside the caller's transaction (ARCH §3.3, §6.2–6.3).
// ---------------------------------------------------------------------------

export type ConsumptionLine = {
  ingredientId: string;
  qty: DecimalValue;
  /** Unique per line, e.g. bake:{sessionId}:{itemId}:{ingredientId}. */
  idempotencyKey: string;
};

export type Shortage = {
  ingredientId: string;
  required: string;
  available: string;
  baseUnit: BaseUnit | null;
};

/**
 * Takes stock for every line at the current WAC. All ingredients are locked first and checked
 * together; if any is short, every shortage is returned and nothing is written.
 */
export async function consumeStock(
  tx: Tx,
  lines: readonly ConsumptionLine[],
  meta: { sourceId: string; adminId: string },
): Promise<
  | {
      ok: true;
      movements: { idempotencyKey: string; movementId: string; unitCost: string; cost: string }[];
    }
  | { ok: false; code: "INSUFFICIENT_STOCK"; shortages: Shortage[] }
> {
  const locked = new Map(
    (
      await lockIngredients(
        tx,
        lines.map((line) => line.ingredientId),
      )
    ).map((row) => [row.id, row]),
  );
  // Each line is deducted at the stored 4 dp scale, so check exactly what will be written.
  const rounded = lines.map((line) => ({ ...line, qty: roundTo(line.qty, SCALE.qty) }));
  const required = new Map<string, DecimalValue>();
  for (const line of rounded) {
    if (line.qty.lte(0)) throw new RangeError("Consumption quantities must be more than 0");
    // Pieces are deducted whole (D-01): the caller rounds scaled eggs up before calling.
    if (locked.get(line.ingredientId)?.baseUnit === "PIECE" && !line.qty.isInteger()) {
      throw new RangeError("Pieces are consumed in whole numbers");
    }
    required.set(
      line.ingredientId,
      (required.get(line.ingredientId) ?? new Decimal(0)).plus(line.qty),
    );
  }
  const shortages: Shortage[] = [];
  for (const [ingredientId, qty] of required) {
    const ingredient = locked.get(ingredientId);
    const available = ingredient?.stockQty ?? new Decimal(0);
    // No WAC means no cost basis: treated as nothing usable in stock (ARCH §4.4).
    if (!ingredient || qty.gt(available) || ingredient.avgUnitCost === null) {
      shortages.push({
        ingredientId,
        required: toDbString(qty, SCALE.qty),
        available: toDbString(available, SCALE.qty),
        baseUnit: ingredient?.baseUnit ?? null,
      });
    }
  }
  if (shortages.length > 0) return { ok: false, code: "INSUFFICIENT_STOCK", shortages };

  const movements = [];
  for (const line of rounded) {
    const ingredient = locked.get(line.ingredientId);
    const result = ingredient && applyOutgoing(ingredient, line.qty);
    if (!ingredient || !result?.ok) throw new Error("Stock changed under the lock");
    const movement = await writeMovement(tx, ingredient, result.change, {
      type: "BAKING_CONSUMPTION",
      sourceType: "BAKING_SESSION",
      sourceId: meta.sourceId,
      idempotencyKey: line.idempotencyKey,
      adminId: meta.adminId,
    });
    movements.push({
      idempotencyKey: line.idempotencyKey,
      movementId: movement.id,
      unitCost: toDbString(result.change.unitCost, SCALE.unitCost),
      cost: toDbString(result.change.valueDelta.negated(), SCALE.money),
    });
  }
  return { ok: true, movements };
}

/**
 * Returns stock taken by outgoing movements, each at its original unit cost (ARCH §4.5, §6.3).
 * A movement can be reversed only once (unique reverses_movement_id).
 */
export async function reverseMovements(
  tx: Tx,
  movementIds: readonly string[],
  meta: {
    reason: string;
    adminId: string;
    sourceType: "BAKING_SESSION" | "MANUAL";
    sourceId?: string;
  },
): Promise<{ movementId: string; reversalId: string }[]> {
  const originals = await tx.stockMovement.findMany({
    where: { id: { in: [...movementIds] } },
    select: {
      id: true,
      ingredientId: true,
      qtyDelta: true,
      unitCost: true,
      reversedBy: { select: { id: true } },
    },
  });
  if (originals.length !== new Set(movementIds).size) {
    throw new DomainError("NOT_FOUND", "A stock movement to reverse no longer exists.");
  }
  for (const original of originals) {
    if (original.reversedBy) {
      throw new DomainError("ALREADY_REVERSED", "This stock has already been returned.");
    }
    if (!dec(original.qtyDelta).isNegative()) {
      throw new RangeError("Only outgoing movements are reversed here");
    }
  }
  const locked = new Map(
    (
      await lockIngredients(
        tx,
        originals.map((m) => m.ingredientId),
      )
    ).map((row) => [row.id, row]),
  );
  const reversals = [];
  for (const original of originals) {
    const ingredient = locked.get(original.ingredientId);
    if (!ingredient) throw notFound();
    const qty = dec(original.qtyDelta).negated();
    const change = incomingAt(ingredient, qty, dec(original.unitCost));
    const reversal = await writeMovement(tx, ingredient, change, {
      type: "REVERSAL",
      sourceType: meta.sourceType,
      sourceId: meta.sourceId ?? null,
      reversesMovementId: original.id,
      reason: meta.reason,
      idempotencyKey: `reverse:${original.id}`,
      adminId: meta.adminId,
    });
    reversals.push({ movementId: original.id, reversalId: reversal.id });
  }
  return reversals;
}
