import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ok, type ActionResult } from "@/lib/action-result";
import { Decimal, SCALE, toDbString } from "@/lib/decimal";
import { dayToDate } from "@/lib/dates";
import { DomainError, catchDomainError } from "@/lib/domain-error";
import { getCookieType, getRecipeVersion } from "@/features/recipes/queries";
import { getOvenRate } from "@/features/settings/queries";
import type { ScaleLineInput } from "@/features/calculator/scale.calc";
import { estimateSession } from "./session.calc";
import type { CancelDraftInput, CreateDraftInput, DraftFields, UpdateDraftInput } from "./schemas";

// Draft baking sessions (M7, ARCH §4.9, §4.10, §6.2). The client sends inputs only: the server
// reads each recipe version at today's estimate unit costs, allocates the oven at the session's
// rate snapshot, and stores ESTIMATED cost snapshots, replaced on every save (D-44). Drafts never
// touch stock: only confirmation (M8) does.

const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;
/** decimal(18,10) for the factor. */
const FACTOR_SCALE = 10;
/** The largest values the columns hold: decimal(14,4) for money, decimal(18,10) for the factor. */
const MAX_MONEY = new Decimal("9999999999.9999");
const MAX_FACTOR = new Decimal("99999999.9999999999");

export type SavedDraft = { sessionId: string; lockVersion: number };

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

type ScaledVersion = {
  id: string;
  lines: ScaleLineInput[];
  baseDoughG: Decimal;
};

/**
 * The recipe versions the items use, read with today's estimate unit costs (§4.10). Versions
 * never change (D-37), so reading outside the transaction is safe. Archived versions and cookie
 * types can't be added, but a draft keeps the ones it already has (`kept`).
 */
async function loadVersions(
  fields: DraftFields,
  kept: ReadonlySet<string> = new Set(),
): Promise<Map<string, ScaledVersion>> {
  const versions = new Map<string, ScaledVersion>();
  const fieldErrors: Record<string, string[]> = {};
  for (const [index, item] of fields.items.entries()) {
    const version = await getRecipeVersion(item.recipeVersionId);
    const cookieType = version && (await getCookieType(version.recipeId));
    const path = `items.${index}.recipeVersionId`;
    if (!version || !cookieType) {
      fieldErrors[path] = ["This recipe version no longer exists"];
      continue;
    }
    if ((version.archived || cookieType.archived) && !kept.has(version.id)) {
      fieldErrors[path] = ["This recipe version or cookie type is archived. Choose another one"];
      continue;
    }
    versions.set(version.id, {
      id: version.id,
      baseDoughG: new Decimal(version.baseDoughG),
      lines: version.lines.map((line) => ({
        ingredientId: line.ingredientId,
        unit: line.baseUnit,
        qty: new Decimal(line.qty),
        unitCost: line.unitCost === null ? null : new Decimal(line.unitCost),
      })),
    });
  }
  if (Object.keys(fieldErrors).length > 0) {
    throw new DomainError("VERSION_UNAVAILABLE", "Some cookie types can't be used.", fieldErrors);
  }
  return versions;
}

/**
 * The rows a draft save writes: items with their ESTIMATED snapshots, and the session's own
 * snapshots. Rounded only here, when persisting, to the column scale (CLAUDE.md).
 */
function estimate(fields: DraftFields, versions: Map<string, ScaledVersion>, ovenRate: Decimal) {
  // The same calc as the editor's live preview (§4.9), so the saved estimate matches it.
  const session = estimateSession({
    items: fields.items.map((item) => {
      const version = versions.get(item.recipeVersionId);
      if (!version) throw new Error("An item's version wasn't loaded");
      return {
        lines: version.lines,
        baseDoughG: version.baseDoughG,
        cookieWeightG: new Decimal(item.cookieWeightG),
        cookiesProduced: item.cookiesProduced,
        wasteCount: item.wasteCount,
      };
    }),
    ovenMinutes: fields.ovenMinutes,
    ovenRate,
  });
  // Valid inputs can still give values the columns can't hold: refuse them clearly.
  if (session.items.some((result) => result.factor.toDecimalPlaces(FACTOR_SCALE).isZero())) {
    throw new DomainError(
      "TOO_SMALL",
      "A cookie is too small for its recipe to scale. Use a larger weight per cookie.",
    );
  }
  if (
    session.totalCost.gt(MAX_MONEY) ||
    session.items.some((result) => result.factor.gt(MAX_FACTOR))
  ) {
    throw new DomainError(
      "TOO_LARGE",
      "This session is too large to save. Use fewer or smaller cookies.",
    );
  }
  const money = (value: Decimal) => toDbString(value, SCALE.money);
  const items = fields.items.map((item, index) => {
    const result = session.items[index];
    if (!result) throw new Error("An item has no estimate");
    const perCookie = (value: Decimal) => money(value.div(item.cookiesProduced));
    return {
      recipeVersionId: item.recipeVersionId,
      sortOrder: index,
      cookieWeightG: item.cookieWeightG,
      cookiesProduced: item.cookiesProduced,
      wasteCount: item.wasteCount,
      doughG: toDbString(result.totalDoughG, SCALE.qty),
      factor: toDbString(result.factor, FACTOR_SCALE),
      snapshots: [
        {
          kind: "ESTIMATED",
          component: "INGREDIENT",
          amount: money(result.ingredientCost),
          perCookie: perCookie(result.ingredientCost),
          meta: { complete: result.complete },
        },
        {
          kind: "ESTIMATED",
          component: "OVEN",
          amount: money(result.ovenCost),
          perCookie: perCookie(result.ovenCost),
        },
      ] satisfies Prisma.CostSnapshotCreateWithoutBakingSessionItemInput[],
    };
  });
  const perCookie = (value: Decimal) => money(value.div(session.totalCookies));
  const sessionSnapshots: Prisma.CostSnapshotCreateWithoutBakingSessionInput[] = [
    {
      kind: "ESTIMATED",
      component: "INGREDIENT",
      amount: money(session.ingredientCost),
      perCookie: perCookie(session.ingredientCost),
      meta: { complete: session.complete },
    },
    {
      kind: "ESTIMATED",
      component: "OVEN",
      amount: money(session.ovenCost),
      perCookie: perCookie(session.ovenCost),
      meta: { minutes: fields.ovenMinutes, ovenRate: ovenRate.toFixed() },
    },
  ];
  return { items, sessionSnapshots };
}

type Estimate = ReturnType<typeof estimate>;

function sessionColumns(fields: DraftFields) {
  return {
    bakedOn: dayToDate(fields.bakedOn),
    ovenMinutes: fields.ovenMinutes,
    ovenTemperatureC: fields.ovenTemperatureC,
    preheatMinutes: fields.preheatMinutes,
    notes: fields.notes,
  };
}

function itemRows(
  rows: Estimate["items"],
): Prisma.BakingSessionItemCreateWithoutBakingSessionInput[] {
  return rows.map(({ snapshots, recipeVersionId, ...item }) => ({
    ...item,
    recipeVersion: { connect: { id: recipeVersionId } },
    costSnapshots: { create: snapshots },
  }));
}

/**
 * The draft a form key already created, so a second submit returns it (ARCH §6.4). A key reused
 * for different inputs (e.g. a restored page, D-36) is refused instead.
 */
async function createdWithKey(input: CreateDraftInput): Promise<SavedDraft | null> {
  const saved = await db.bakingSession.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    select: {
      id: true,
      lockVersion: true,
      bakedOn: true,
      ovenMinutes: true,
      ovenTemperatureC: true,
      preheatMinutes: true,
      notes: true,
      items: {
        orderBy: { sortOrder: "asc" },
        select: {
          recipeVersionId: true,
          cookiesProduced: true,
          wasteCount: true,
          cookieWeightG: true,
        },
      },
    },
  });
  if (!saved) return null;
  const sameForm =
    saved.bakedOn.getTime() === dayToDate(input.bakedOn).getTime() &&
    saved.ovenMinutes === input.ovenMinutes &&
    saved.ovenTemperatureC === input.ovenTemperatureC &&
    saved.preheatMinutes === input.preheatMinutes &&
    saved.notes === input.notes &&
    saved.items.length === input.items.length &&
    saved.items.every((item, index) => {
      const sent = input.items[index];
      return (
        sent !== undefined &&
        item.recipeVersionId === sent.recipeVersionId &&
        item.cookiesProduced === sent.cookiesProduced &&
        item.wasteCount === sent.wasteCount &&
        item.cookieWeightG.equals(sent.cookieWeightG)
      );
    });
  if (!sameForm) {
    throw new DomainError(
      "FORM_REUSED",
      "This form was already used. Reload the page and try again.",
    );
  }
  return { sessionId: saved.id, lockVersion: saved.lockVersion };
}

/** Records a new draft session at today's oven rate, which it keeps from then on (§4.9). */
export async function createDraft(
  input: CreateDraftInput,
  adminId: string,
): Promise<ActionResult<SavedDraft>> {
  return catchDomainError(async () => {
    const replay = await createdWithKey(input);
    if (replay) return ok(replay);
    const versions = await loadVersions(input);
    const ovenRate = await getOvenRate();
    const { items, sessionSnapshots } = estimate(input, versions, new Decimal(ovenRate));
    try {
      const saved = await db.$transaction(
        (tx) =>
          tx.bakingSession.create({
            data: {
              ...sessionColumns(input),
              ovenRateSnapshot: ovenRate,
              idempotencyKey: input.idempotencyKey,
              createdById: adminId,
              items: { create: itemRows(items) },
              costSnapshots: { create: sessionSnapshots },
            },
            select: { id: true, lockVersion: true },
          }),
        TX_OPTIONS,
      );
      return ok({ sessionId: saved.id, lockVersion: saved.lockVersion });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // A concurrent submit of the same form won the race.
      const raced = await createdWithKey(input);
      if (raced) return ok(raced);
      throw error;
    }
  });
}

function notDraft(status: string) {
  return new DomainError(
    "NOT_DRAFT",
    `This session is ${status.toLowerCase()}, so it can't be changed. Reload to see it.`,
  );
}

/**
 * Claims the draft for a write: bumps lock_version only if it is still the draft the form was
 * opened on. Otherwise says why not, without writing anything (§6.2).
 */
async function claimDraft(
  tx: Prisma.TransactionClient,
  sessionId: string,
  lockVersion: number,
  data: Prisma.BakingSessionUncheckedUpdateManyInput,
): Promise<void> {
  const claimed = await tx.bakingSession.updateMany({
    where: { id: sessionId, status: "DRAFT", lockVersion },
    data: { ...data, lockVersion: { increment: 1 } },
  });
  if (claimed.count === 1) return;
  const current = await tx.bakingSession.findUnique({
    where: { id: sessionId },
    select: { status: true },
  });
  if (!current) throw new DomainError("NOT_FOUND", "This baking session no longer exists.");
  if (current.status !== "DRAFT") throw notDraft(current.status);
  throw new DomainError(
    "STALE",
    "This session was changed after you opened it. Reload to see the latest version.",
  );
}

/** Saves the editor's state over a draft: its fields, items and estimates are replaced. */
export async function updateDraft(input: UpdateDraftInput): Promise<ActionResult<SavedDraft>> {
  return catchDomainError(async () => {
    const current = await db.bakingSession.findUnique({
      where: { id: input.sessionId },
      select: {
        status: true,
        ovenRateSnapshot: true,
        items: { select: { recipeVersionId: true } },
      },
    });
    if (!current) throw new DomainError("NOT_FOUND", "This baking session no longer exists.");
    // Said first, so a confirmed or cancelled session never reports a version problem instead.
    // The claim in the transaction still decides (a cancel can land after this read).
    if (current.status !== "DRAFT") throw notDraft(current.status);
    const versions = await loadVersions(
      input,
      new Set(current.items.map((item) => item.recipeVersionId)),
    );
    // The rate snapshot never changes after the draft was created (§4.9).
    const { items, sessionSnapshots } = estimate(
      input,
      versions,
      new Decimal(current.ovenRateSnapshot.toString()),
    );
    const saved = await db.$transaction(async (tx) => {
      await claimDraft(tx, input.sessionId, input.lockVersion, sessionColumns(input));
      const old = { bakingSessionId: input.sessionId };
      await tx.costSnapshot.deleteMany({
        where: { OR: [old, { bakingSessionItem: old }], kind: "ESTIMATED" },
      });
      await tx.bakingSessionItem.deleteMany({ where: old });
      return tx.bakingSession.update({
        where: { id: input.sessionId },
        data: { items: { create: itemRows(items) }, costSnapshots: { create: sessionSnapshots } },
        select: { id: true, lockVersion: true },
      });
    }, TX_OPTIONS);
    return ok({ sessionId: saved.id, lockVersion: saved.lockVersion });
  });
}

/** Cancels a draft. It is kept, read-only, and never consumes anything (§6.2). */
export async function cancelDraft(
  input: CancelDraftInput,
  adminId: string,
): Promise<ActionResult<SavedDraft>> {
  return catchDomainError(async () => {
    try {
      await db.$transaction(
        (tx) =>
          claimDraft(tx, input.sessionId, input.lockVersion, {
            status: "CANCELLED",
            cancelledAt: new Date(),
            cancelledById: adminId,
          }),
        TX_OPTIONS,
      );
    } catch (error) {
      // A second click on Cancel finds it already cancelled: that is what was asked for.
      if (!(error instanceof DomainError && error.code === "NOT_DRAFT")) throw error;
      const current = await db.bakingSession.findUnique({
        where: { id: input.sessionId },
        select: { status: true, lockVersion: true },
      });
      if (current?.status !== "CANCELLED") throw error;
      return ok({ sessionId: input.sessionId, lockVersion: current.lockVersion });
    }
    return ok({ sessionId: input.sessionId, lockVersion: input.lockVersion + 1 });
  });
}
