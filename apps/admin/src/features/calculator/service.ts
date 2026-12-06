import "server-only";
import { Prisma } from "@haru/db";
import { db } from "@/lib/db";
import { ok, type ActionResult } from "@haru/domain/action-result";
import { Decimal, SCALE, toDbString } from "@haru/domain/decimal";
import { DomainError, catchDomainError } from "@haru/domain/domain-error";
import { getCookieType, getRecipeVersion } from "@/features/recipes/queries";
import { getOvenRate } from "@/features/settings/queries";
import { estimatedTotal, scaleRecipe } from "./scale.calc";
import type { SaveCalculationInput } from "./schemas";

// Saves calculator results (M6, ARCH §4.8, §4.10). The client sends only the inputs: the server
// reads the recipe version and today's estimate unit costs, scales, and stores the result with
// an ESTIMATED cost snapshot. It never touches stock. The database keeps the result unchanged
// afterwards (D-40).

const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;
/** decimal(18,10) for the factor. */
const FACTOR_SCALE = 10;
/** The largest values the columns hold: decimal(14,4) for money, decimal(18,10) for the factor. */
const MAX_MONEY = new Decimal("9999999999.9999");
const MAX_FACTOR = new Decimal("99999999.9999999999");

export type SavedCalculation = { calculationId: string };

/** One line of the stored snapshot. Strings, so nothing is lost to a float. */
export type CalculationLineSnapshot = {
  ingredientId: string;
  name: string;
  unit: "G" | "ML" | "PIECE";
  /** The recipe's quantity in the base unit. */
  recipeQty: string;
  displayQty: string;
  costQty: string;
  unitCost: string | null;
  costSource: "WAC" | "LATEST_PRICE" | "NONE";
  lineCost: string | null;
};

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/**
 * The calculation a form key already saved, so a second submit returns it (ARCH §6.4). A key
 * reused for different inputs (e.g. a restored page, D-36) is refused instead.
 */
async function savedWithKey(input: SaveCalculationInput): Promise<SavedCalculation | null> {
  const saved = await db.recipeCalculation.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    select: {
      id: true,
      recipeVersionId: true,
      cookies: true,
      cookieWeightG: true,
      expectedOvenMinutes: true,
      name: true,
    },
  });
  if (!saved) return null;
  const sameForm =
    saved.recipeVersionId === input.recipeVersionId &&
    saved.cookies === input.cookies &&
    saved.cookieWeightG.equals(input.cookieWeightG) &&
    saved.expectedOvenMinutes === input.expectedOvenMinutes &&
    saved.name === input.name;
  if (!sameForm) {
    throw new DomainError(
      "FORM_REUSED",
      "This form was already used. Reload the page and try again.",
    );
  }
  return { calculationId: saved.id };
}

export async function saveCalculation(
  input: SaveCalculationInput,
  adminId: string,
): Promise<ActionResult<SavedCalculation>> {
  return catchDomainError(async () => {
    const replay = await savedWithKey(input);
    if (replay) return ok(replay);

    // Versions never change (D-37), so reading outside the transaction is safe; unit costs are
    // the estimate at this moment, which is what the snapshot records (§4.10).
    const version = await getRecipeVersion(input.recipeVersionId);
    const cookieType = version && (await getCookieType(version.recipeId));
    if (!version || !cookieType) {
      throw new DomainError("NOT_FOUND", "This recipe version no longer exists.");
    }
    if (version.archived || cookieType.archived) {
      throw new DomainError(
        "ARCHIVED",
        "This recipe version or cookie type is archived. Choose another one.",
      );
    }
    const result = scaleRecipe({
      lines: version.lines.map((line) => ({
        ingredientId: line.ingredientId,
        unit: line.baseUnit,
        qty: new Decimal(line.qty),
        unitCost: line.unitCost === null ? null : new Decimal(line.unitCost),
      })),
      baseDoughG: new Decimal(version.baseDoughG),
      cookies: input.cookies,
      cookieWeightG: new Decimal(input.cookieWeightG),
    });
    const lines: CalculationLineSnapshot[] = result.lines.map((line, index) => {
      const source = version.lines[index];
      if (!source) throw new Error("A scaled line has no recipe line");
      return {
        ingredientId: line.ingredientId,
        name: source.name,
        unit: line.unit,
        recipeQty: source.qty,
        displayQty: line.displayQty.toFixed(),
        costQty: line.costQty.toFixed(),
        unitCost: source.unitCost,
        costSource: source.costSource,
        lineCost: line.lineCost && line.lineCost.toFixed(),
      };
    });
    // Rounded only when persisting, to the column scale (CLAUDE.md).
    // With an expected oven time, the oven share (one cookie type: all of it) joins the estimate
    // at today's oven rate, kept as its own component (§4.10, §4.11, D-41).
    const ovenRate = input.expectedOvenMinutes === null ? null : new Decimal(await getOvenRate());
    const total = estimatedTotal({
      ingredientCost: result.ingredientCost,
      cookies: input.cookies,
      ovenMinutes: input.expectedOvenMinutes,
      ovenRate: ovenRate ?? new Decimal(0),
    });
    // Valid inputs can still give totals the columns can't hold (e.g. 100,000 cookies of 10 kg of
    // an expensive recipe): refuse them with a clear message instead of a database error.
    if (total.totalCost.gt(MAX_MONEY) || result.factor.gt(MAX_FACTOR)) {
      throw new DomainError(
        "TOO_LARGE",
        "This calculation is too large to save. Use fewer or smaller cookies.",
      );
    }
    const money = (value: Decimal) => toDbString(value, SCALE.money);
    const perCookie = (value: Decimal) => money(value.div(input.cookies));
    const snapshots: Prisma.CostSnapshotCreateWithoutRecipeCalculationInput[] = [
      {
        kind: "ESTIMATED",
        component: "INGREDIENT",
        amount: money(result.ingredientCost),
        perCookie: perCookie(result.ingredientCost),
        meta: { complete: result.complete },
      },
    ];
    if (total.ovenCost && ovenRate) {
      snapshots.push({
        kind: "ESTIMATED",
        component: "OVEN",
        amount: money(total.ovenCost),
        perCookie: perCookie(total.ovenCost),
        meta: { minutes: input.expectedOvenMinutes, ovenRate: ovenRate.toFixed() },
      });
    }

    try {
      const saved = await db.$transaction(
        (tx) =>
          tx.recipeCalculation.create({
            data: {
              name: input.name,
              recipeVersionId: version.id,
              cookies: input.cookies,
              cookieWeightG: input.cookieWeightG,
              totalDoughG: toDbString(result.totalDoughG, SCALE.qty),
              factor: toDbString(result.factor, FACTOR_SCALE),
              lines,
              expectedOvenMinutes: input.expectedOvenMinutes,
              ingredientCost: money(result.ingredientCost),
              // The estimated total per cookie: ingredients, plus the oven when given (D-41).
              costPerCookie: money(total.costPerCookie),
              idempotencyKey: input.idempotencyKey,
              createdById: adminId,
              // Written with the calculation; the database refuses them later (D-40).
              costSnapshots: {
                create: snapshots,
              },
            },
            select: { id: true },
          }),
        TX_OPTIONS,
      );
      return ok({ calculationId: saved.id });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // A concurrent submit of the same form won the race.
      const raced = await savedWithKey(input);
      if (raced) return ok(raced);
      throw error;
    }
  });
}

/** Archives (hides) or restores a saved calculation. It is never deleted or changed (D-40). */
export async function setCalculationArchived(
  calculationId: string,
  archived: boolean,
): Promise<ActionResult<SavedCalculation>> {
  const exists = await db.recipeCalculation.count({ where: { id: calculationId } });
  if (exists === 0) {
    return new DomainError("NOT_FOUND", "This calculation no longer exists.").toResult();
  }
  // Only a change of state writes, so a repeat keeps the first archive time.
  await db.recipeCalculation.updateMany({
    where: { id: calculationId, archivedAt: archived ? null : { not: null } },
    data: { archivedAt: archived ? new Date() : null },
  });
  return ok({ calculationId });
}
