import "server-only";
import { Prisma } from "@haru/db";
import { db } from "@/lib/db";
import { fail, ok, type ActionResult } from "@haru/domain/action-result";
import { Decimal, SCALE, roundTo, toDbString } from "@haru/domain/decimal";
import { DomainError, catchDomainError } from "@haru/domain/domain-error";
import { isInputUnitFor } from "@/lib/units";
import { lockIngredientsForRecipe } from "@/features/inventory/service";
import { deleteImage, storeImage } from "./image-storage";
import { estimatedDough, type DoughLine } from "./recipe.calc";
import type {
  CreateCookieTypeInput,
  RecipeVersionInput,
  SaveRecipeVersionInput,
  UpdateCookieTypeInput,
} from "./schemas";

// Writes cookie types and recipe versions (ARCH §4.7). Every recipe save creates a new,
// immutable version; the database rejects edits to saved ones (D-37). A save locks the cookie
// type row, so version numbers can't collide, and shares a lock on its ingredients, so their
// base unit can't change while the lines are checked against it.

type Tx = Prisma.TransactionClient;

const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;
/** The largest value a Decimal(14,4) column holds. */
const MAX_COLUMN = new Decimal("9999999999.9999");

export type SavedVersion = { recipeId: string; versionId: string; versionNumber: number };

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

const DUPLICATE_NAME = "A cookie type with this name already exists.";

function duplicateName(): ActionResult<never> {
  return fail("DUPLICATE_NAME", DUPLICATE_NAME, { name: [DUPLICATE_NAME] });
}

function notFound(): DomainError {
  return new DomainError("NOT_FOUND", "This cookie type no longer exists.");
}

/**
 * The version a form key already saved, so a second submit returns it (ARCH §6.4). `matches`
 * says whether that version came from this same form; a key reused by a different form (e.g. a
 * restored page, D-36) is refused rather than answered with another recipe's result.
 */
async function savedWithKey(
  client: Tx,
  idempotencyKey: string,
  matches: (version: { recipeId: string; versionNumber: number; recipeName: string }) => boolean,
): Promise<SavedVersion | null> {
  const version = await client.recipeVersion.findUnique({
    where: { idempotencyKey },
    select: { id: true, recipeId: true, versionNumber: true, recipe: { select: { name: true } } },
  });
  if (!version) return null;
  if (!matches({ ...version, recipeName: version.recipe.name })) {
    throw new DomainError(
      "FORM_REUSED",
      "This form was already used. Reload the page and try again.",
    );
  }
  return {
    recipeId: version.recipeId,
    versionId: version.id,
    versionNumber: version.versionNumber,
  };
}

/** Creates a cookie type and its version 1, which becomes the current version. */
export async function createCookieType(
  input: CreateCookieTypeInput,
  adminId: string,
): Promise<ActionResult<SavedVersion>> {
  const sameForm = (version: { versionNumber: number; recipeName: string }) =>
    version.versionNumber === 1 && version.recipeName === input.name;
  return catchDomainError(async () => {
    const replay = await savedWithKey(db, input.idempotencyKey, sameForm);
    if (replay) return ok(replay);
    try {
      return await db.$transaction(async (tx) => {
        const recipe = await tx.recipe.create({
          // The database sets name_key with Postgres' lower() (trigger, D-31).
          data: {
            name: input.name,
            nameKey: input.name.toLowerCase(),
            description: input.description,
            createdById: adminId,
          },
          select: { id: true },
        });
        const saved = await writeVersion(tx, recipe.id, 1, input.version, {
          idempotencyKey: input.idempotencyKey,
          adminId,
        });
        return ok(saved);
      }, TX_OPTIONS);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // A concurrent submit of the same form wins the race; anything else is a taken name.
      const raced = await savedWithKey(db, input.idempotencyKey, sameForm);
      return raced ? ok(raced) : duplicateName();
    }
  });
}

/**
 * Saves a recipe edit as version n+1 and makes it current. Refused if the cookie type is
 * archived, or if a newer version was saved since the form was opened (`baseVersionId`).
 */
export async function saveRecipeVersion(
  input: SaveRecipeVersionInput,
  adminId: string,
): Promise<ActionResult<SavedVersion>> {
  const sameForm = (version: { recipeId: string }) => version.recipeId === input.recipeId;
  return catchDomainError(async () => {
    const replay = await savedWithKey(db, input.idempotencyKey, sameForm);
    if (replay) return ok(replay);
    try {
      return await db.$transaction(async (tx) => {
        const [recipe] = await tx.$queryRaw<
          { current_version_id: string | null; archived: boolean }[]
        >`
          SELECT current_version_id, archived_at IS NOT NULL AS archived
            FROM recipes
           WHERE id = ${input.recipeId}
             FOR UPDATE`;
        if (!recipe) throw notFound();
        // Under the lock: a double-click waits here for the first save, then returns it.
        const raced = await savedWithKey(tx, input.idempotencyKey, sameForm);
        if (raced) return ok(raced);
        if (recipe.archived) {
          throw new DomainError("ARCHIVED", "This cookie type is archived. Restore it first.");
        }
        if (recipe.current_version_id !== input.baseVersionId) {
          throw new DomainError(
            "STALE_VERSION",
            "This recipe was changed after you opened it. Reload to see the latest version.",
          );
        }
        const last = await tx.recipeVersion.aggregate({
          where: { recipeId: input.recipeId },
          _max: { versionNumber: true },
        });
        const saved = await writeVersion(
          tx,
          input.recipeId,
          (last._max.versionNumber ?? 0) + 1,
          input.version,
          { idempotencyKey: input.idempotencyKey, adminId },
        );
        return ok(saved);
      }, TX_OPTIONS);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const raced = await savedWithKey(db, input.idempotencyKey, sameForm);
      if (raced) return ok(raced);
      throw error;
    }
  });
}

/** Renames or re-describes a cookie type. Not versioned: every version shows the new name. */
export async function updateCookieType(
  input: UpdateCookieTypeInput,
): Promise<ActionResult<{ recipeId: string }>> {
  try {
    const { count } = await db.recipe.updateMany({
      where: { id: input.recipeId },
      data: {
        name: input.name,
        nameKey: input.name.toLowerCase(),
        description: input.description,
      },
    });
    return count === 0 ? notFound().toResult() : ok({ recipeId: input.recipeId });
  } catch (error) {
    if (isUniqueViolation(error)) return duplicateName();
    throw error;
  }
}

/**
 * Sets or removes a cookie type's image (D-43). The new file is stored first and the row then
 * points at it; the old file is deleted only after that update, so the page never shows a
 * missing image. A cookie type that no longer exists keeps no orphaned file.
 */
export async function setCookieTypeImage(
  recipeId: string,
  image: Uint8Array | null,
): Promise<ActionResult<{ recipeId: string }>> {
  return catchDomainError(async () => {
    const existing = await db.recipe.findUnique({ where: { id: recipeId }, select: { id: true } });
    if (!existing) throw notFound();
    const stored = image ? await storeImage(image) : null;
    let previous: string | null;
    try {
      previous = await db.$transaction(async (tx) => {
        const [row] = await tx.$queryRaw<{ image_path: string | null }[]>`
          SELECT image_path FROM recipes WHERE id = ${recipeId} FOR UPDATE`;
        if (!row) throw notFound();
        await tx.recipe.update({ where: { id: recipeId }, data: { imagePath: stored } });
        return row.image_path;
      }, TX_OPTIONS);
    } catch (error) {
      if (stored) await deleteImage(stored);
      throw error;
    }
    if (previous && previous !== stored) await deleteImage(previous);
    return ok({ recipeId });
  });
}

/** Archives (hides) or restores a cookie type. Cookie types are never deleted (ARCH §5.2). */
export async function setCookieTypeArchived(
  recipeId: string,
  archived: boolean,
): Promise<ActionResult<{ recipeId: string }>> {
  const { count } = await db.recipe.updateMany({
    where: { id: recipeId },
    data: { archivedAt: archived ? new Date() : null },
  });
  return count === 0 ? notFound().toResult() : ok({ recipeId });
}

/**
 * Archives (hides from pickers) or restores a recipe version. The current version can't be
 * archived. Locks the cookie-type row like a save, so a save can't make it current meanwhile.
 */
export async function setRecipeVersionArchived(
  versionId: string,
  archived: boolean,
): Promise<ActionResult<{ recipeId: string; versionId: string }>> {
  return catchDomainError(() =>
    db.$transaction(async (tx) => {
      const version = await tx.recipeVersion.findUnique({
        where: { id: versionId },
        select: { recipeId: true },
      });
      if (!version) throw new DomainError("NOT_FOUND", "This recipe version no longer exists.");
      const [recipe] = await tx.$queryRaw<{ current_version_id: string | null }[]>`
        SELECT current_version_id FROM recipes WHERE id = ${version.recipeId} FOR UPDATE`;
      if (archived && recipe?.current_version_id === versionId) {
        throw new DomainError(
          "CURRENT_VERSION",
          "The current version can't be archived. Save a newer version first.",
        );
      }
      // Only a change of state writes, so a repeat keeps the first archive time.
      await tx.recipeVersion.updateMany({
        where: { id: versionId, archivedAt: archived ? null : { not: null } },
        data: { archivedAt: archived ? new Date() : null },
      });
      return ok({ recipeId: version.recipeId, versionId });
    }, TX_OPTIONS),
  );
}

/**
 * Checks the lines against their ingredients (under a share lock), then writes the version,
 * its lines and the dough estimate snapshot, and points the cookie type at it.
 */
async function writeVersion(
  tx: Tx,
  recipeId: string,
  versionNumber: number,
  version: RecipeVersionInput,
  meta: { idempotencyKey: string; adminId: string },
): Promise<SavedVersion> {
  const ingredients = await lockIngredientsForRecipe(
    tx,
    version.lines.map((line) => line.ingredientId),
  );
  const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  const fieldErrors: Record<string, string[]> = {};
  const doughLines: DoughLine[] = [];
  for (const [index, line] of version.lines.entries()) {
    const ingredient = byId.get(line.ingredientId);
    if (!ingredient) {
      fieldErrors[`lines.${index}.ingredientId`] = ["This ingredient no longer exists"];
    } else if (ingredient.archived) {
      fieldErrors[`lines.${index}.ingredientId`] = [
        `${ingredient.name} is archived. Remove it or restore the ingredient first.`,
      ];
    } else if (!isInputUnitFor(ingredient.baseUnit, line.unit)) {
      // A piece unit only accepts whole numbers (schema), so this also keeps eggs whole.
      fieldErrors[`lines.${index}.unit`] = [
        "Choose a unit that matches the ingredient's base unit.",
      ];
    } else {
      doughLines.push({ qty: new Decimal(line.qty), gramsPerUnit: ingredient.gramsPerUnit });
    }
  }
  if (Object.keys(fieldErrors).length > 0) {
    throw new DomainError(
      "INVALID_LINES",
      "Check the highlighted ingredients and try again.",
      fieldErrors,
    );
  }
  const dough = roundTo(estimatedDough(doughLines), SCALE.qty);
  if (dough.gt(MAX_COLUMN)) {
    throw new DomainError("TOO_LARGE", "This recipe's dough weight is too large to record.");
  }
  // The base dough weight is a divisor (cost per gram, scale factor), so it can't be 0.
  if (dough.isZero() && version.measuredDoughG === null) {
    const message = "The estimated dough weight is 0 g. Enter the measured dough weight.";
    throw new DomainError("NO_DOUGH_WEIGHT", message, { measuredDoughG: [message] });
  }

  const created = await tx.recipeVersion.create({
    data: {
      recipeId,
      versionNumber,
      standardCookieWeightG: version.standardCookieWeightG,
      expectedYield: version.expectedYield,
      estimatedDoughG: toDbString(dough, SCALE.qty),
      measuredDoughG: version.measuredDoughG,
      notes: version.notes,
      idempotencyKey: meta.idempotencyKey,
      createdById: meta.adminId,
      lines: {
        create: version.lines.map((line, index) => ({
          ingredientId: line.ingredientId,
          qty: line.qty,
          sortOrder: index,
          note: line.note,
        })),
      },
    },
    select: { id: true },
  });
  await tx.recipe.update({ where: { id: recipeId }, data: { currentVersionId: created.id } });
  return { recipeId, versionId: created.id, versionNumber };
}
