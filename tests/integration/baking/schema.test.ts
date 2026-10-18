// M7 task T7.1 (narrowed in M8, D-46): the database guards for baking sessions, their items, consumption and cost
// snapshots (ARCH §4.9, §5.2, §5.4, §6.2, §6.3, D-44). Rows are written straight through Prisma,
// or raw SQL where a trigger's message matters (Prisma reports trigger errors without it), so
// each constraint is tested on its own, without the service that later sits in front of it.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin } from "../../helpers/auth";
import { buy, makeIngredient } from "../../helpers/inventory";

const prisma = createTestPrisma();
let admin: { id: string };
let flour: string;
let versionIds: string[];

beforeAll(async () => {
  admin = await newAdmin({ name: "Session Keeper" });
});
beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, recipe_calculations, cost_snapshots, baking_sessions, baking_session_items, baking_consumption, ingredients, purchase_options, ingredient_purchases, stock_movements CASCADE`;
  flour = await makeIngredient(admin.id, { name: "Flour", category: "FLOUR_GRAIN" });
  const recipe = await prisma.recipe.create({
    data: { name: "Plan Example", nameKey: "", createdById: admin.id },
  });
  versionIds = [];
  for (const versionNumber of [1, 2]) {
    const version = await prisma.recipeVersion.create({
      data: {
        recipeId: recipe.id,
        versionNumber,
        standardCookieWeightG: "50",
        expectedYield: 12,
        estimatedDoughG: "600",
        idempotencyKey: randomUUID(),
        createdById: admin.id,
        lines: { create: [{ ingredientId: flour, qty: "600", sortOrder: 0 }] },
      },
    });
    versionIds.push(version.id);
  }
});
afterAll(async () => {
  await prisma.$disconnect();
});

function sessionData(
  overrides: Partial<Prisma.BakingSessionUncheckedCreateInput> = {},
): Prisma.BakingSessionUncheckedCreateInput {
  return {
    bakedOn: new Date("2026-10-18"),
    ovenMinutes: 90,
    ovenRateSnapshot: "150",
    idempotencyKey: randomUUID(),
    createdById: admin.id,
    ...overrides,
  };
}

/** G-07's first dough: 12 × 50 g = 600 g, factor 1. */
function itemData(
  overrides: Partial<Prisma.BakingSessionItemUncheckedCreateWithoutBakingSessionInput> = {},
): Prisma.BakingSessionItemUncheckedCreateWithoutBakingSessionInput {
  return {
    recipeVersionId: versionIds[0] ?? "",
    sortOrder: 0,
    cookieWeightG: "50",
    cookiesProduced: 12,
    wasteCount: 0,
    doughG: "600",
    factor: "1",
    ...overrides,
  };
}

const estimate = { kind: "ESTIMATED", component: "INGREDIENT", amount: "180" } as const;

/** A draft with one item, and ESTIMATED snapshots on both. */
async function draft(overrides: Partial<Prisma.BakingSessionUncheckedCreateInput> = {}) {
  const session = await prisma.bakingSession.create({
    data: {
      ...sessionData(overrides),
      costSnapshots: { create: [{ kind: "ESTIMATED", component: "OVEN", amount: "225" }] },
      items: { create: [{ ...itemData(), costSnapshots: { create: [estimate] } }] },
    },
    include: { items: true },
  });
  const [item] = session.items;
  if (!item) throw new Error("no item");
  return { id: session.id, itemId: item.id };
}

type Raw = Pick<typeof prisma, "$executeRaw">;

/** Confirms as baking/service.confirmSession does: the transaction records itself (D-46). */
function confirm(id: string, client: Raw = prisma) {
  return client.$executeRaw`UPDATE baking_sessions SET status = 'CONFIRMED', confirmed_at = now(),
    confirmed_by_id = ${admin.id}, confirmed_xact = pg_current_xact_id(), oven_cost = 225,
    ingredient_cost = 1000, total_cost = 1225, total_cookies = 24, cost_per_cookie = 51.0417
    WHERE id = ${id}`;
}

function reverse(id: string) {
  return prisma.$executeRaw`UPDATE baking_sessions SET status = 'REVERSED', reversed_at = now(),
    reversed_by_id = ${admin.id}, reversal_reason = 'Wrong weights' WHERE id = ${id}`;
}

function cancel(id: string) {
  return prisma.$executeRaw`UPDATE baking_sessions SET status = 'CANCELLED', cancelled_at = now(),
    cancelled_by_id = ${admin.id} WHERE id = ${id}`;
}

describe("baking_sessions", () => {
  it("saves a draft with its items and estimated snapshots", async () => {
    const { id } = await draft({ notes: "Two trays" });
    const row = await prisma.bakingSession.findUniqueOrThrow({
      where: { id },
      include: { items: { include: { costSnapshots: true } }, costSnapshots: true },
    });
    expect(row).toMatchObject({ status: "DRAFT", lockVersion: 0, ovenMinutes: 90 });
    expect(row.bakedOn.toISOString()).toBe("2026-10-18T00:00:00.000Z");
    expect(row.ovenRateSnapshot.toString()).toBe("150");
    expect(row.costSnapshots).toMatchObject([{ kind: "ESTIMATED", component: "OVEN" }]);
    expect(row.items[0]?.costSnapshots).toMatchObject([
      { kind: "ESTIMATED", component: "INGREDIENT" },
    ]);
  });

  it.each([
    ["negative oven minutes", { ovenMinutes: -1 }],
    ["more than a day in the oven", { ovenMinutes: 1441 }],
    ["an oven rate of 0", { ovenRateSnapshot: "0" }],
    ["a temperature of 0", { ovenTemperatureC: 0 }],
    ["a temperature above 400 °C", { ovenTemperatureC: 401 }],
    ["negative preheating", { preheatMinutes: -1 }],
    ["empty notes", { notes: "" }],
    ["notes longer than 1000 characters", { notes: "x".repeat(1001) }],
    ["a negative lock version", { lockVersion: -1 }],
  ])("rejects %s", async (_, overrides) => {
    await expect(prisma.bakingSession.create({ data: sessionData(overrides) })).rejects.toThrow(
      /baking_sessions_inputs_check/,
    );
  });

  it("allows 0 oven minutes (a no-bake trial) and refuses a reused form key", async () => {
    const key = randomUUID();
    await prisma.bakingSession.create({
      data: sessionData({ ovenMinutes: 0, idempotencyKey: key }),
    });
    await expect(
      prisma.bakingSession.create({ data: sessionData({ idempotencyKey: key }) }),
    ).rejects.toThrow(/idempotency_key/);
  });

  it("keeps each status's fields with that status only", async () => {
    await expect(
      prisma.bakingSession.create({ data: sessionData({ confirmedAt: new Date() }) }),
    ).rejects.toThrow(/baking_sessions_status_check/);
    const { id } = await draft();
    await expect(
      prisma.$executeRaw`UPDATE baking_sessions SET status = 'CANCELLED' WHERE id = ${id}`,
    ).rejects.toThrow(/baking_sessions_status_check/);
    await expect(
      prisma.$executeRaw`UPDATE baking_sessions SET status = 'CONFIRMED', confirmed_at = now(),
        confirmed_by_id = ${admin.id}, confirmed_xact = pg_current_xact_id() WHERE id = ${id}`,
    ).rejects.toThrow(/baking_sessions_status_check/);
    // A confirmation records the transaction that made it (D-46), and only that one can.
    await expect(
      prisma.$executeRaw`UPDATE baking_sessions SET status = 'CONFIRMED', confirmed_at = now(),
        confirmed_by_id = ${admin.id}, oven_cost = 225, ingredient_cost = 1000, total_cost = 1225,
        total_cookies = 24, cost_per_cookie = 51.0417 WHERE id = ${id}`,
    ).rejects.toThrow(/baking_sessions_confirmed_xact_check/);
    await expect(
      prisma.$executeRaw`UPDATE baking_sessions SET status = 'CONFIRMED', confirmed_at = now(),
        confirmed_by_id = ${admin.id}, confirmed_xact = '1'::xid8, oven_cost = 225,
        ingredient_cost = 1000, total_cost = 1225, total_cookies = 24, cost_per_cookie = 51.0417
        WHERE id = ${id}`,
    ).rejects.toThrow(/set only by the confirming transaction/);
    await confirm(id);
    for (const reason of ["", " Padded", "x".repeat(501)]) {
      await expect(
        prisma.$executeRaw`UPDATE baking_sessions SET status = 'REVERSED', reversed_at = now(),
          reversed_by_id = ${admin.id}, reversal_reason = ${reason} WHERE id = ${id}`,
      ).rejects.toThrow(/baking_sessions_status_check/);
    }
  });

  it("starts as a draft and is never deleted", async () => {
    await expect(
      prisma.$executeRaw`INSERT INTO baking_sessions (id, baked_on, status, oven_minutes,
        oven_rate_snapshot, idempotency_key, created_by_id, updated_at, cancelled_at, cancelled_by_id)
        VALUES (${randomUUID()}, '2026-10-18', 'CANCELLED', 0, 150, ${randomUUID()}, ${admin.id},
        now(), now(), ${admin.id})`,
    ).rejects.toThrow(/starts as a draft/);
    const { id } = await draft();
    await expect(prisma.$executeRaw`DELETE FROM baking_sessions WHERE id = ${id}`).rejects.toThrow(
      /never deleted/,
    );
  });

  it("edits a draft freely, then freezes it once cancelled", async () => {
    const { id } = await draft();
    await prisma.bakingSession.update({
      where: { id },
      data: { ovenMinutes: 60, notes: "Edited", lockVersion: { increment: 1 } },
    });
    await cancel(id);
    for (const change of [
      prisma.$executeRaw`UPDATE baking_sessions SET notes = 'Again' WHERE id = ${id}`,
      prisma.$executeRaw`UPDATE baking_sessions SET status = 'DRAFT', cancelled_at = NULL,
        cancelled_by_id = NULL WHERE id = ${id}`,
    ]) {
      await expect(change).rejects.toThrow(/A cancelled baking session can't/);
    }
  });

  it("moves only DRAFT → CONFIRMED → REVERSED, and a confirmed session can't be edited", async () => {
    const { id } = await draft();
    await expect(reverse(id)).rejects.toThrow(/A draft baking session can't become reversed/);
    await confirm(id);
    for (const change of [
      prisma.$executeRaw`UPDATE baking_sessions SET oven_minutes = 30 WHERE id = ${id}`,
      prisma.$executeRaw`UPDATE baking_sessions SET total_cost = 1 WHERE id = ${id}`,
      prisma.$executeRaw`UPDATE baking_sessions SET lock_version = lock_version + 1 WHERE id = ${id}`,
    ]) {
      await expect(change).rejects.toThrow(/A confirmed baking session can't be edited/);
    }
    await expect(cancel(id)).rejects.toThrow(/A confirmed baking session can't become cancelled/);
    await reverse(id);
    await expect(
      prisma.$executeRaw`UPDATE baking_sessions SET reversal_reason = 'Other' WHERE id = ${id}`,
    ).rejects.toThrow(/A reversed baking session can't be edited/);
    await expect(confirm(id)).rejects.toThrow(/A reversed baking session can't become confirmed/);
  });

  it("links the correcting draft once", async () => {
    const { id } = await draft();
    await confirm(id);
    await reverse(id);
    const first = await prisma.bakingSession.create({ data: sessionData() });
    const second = await prisma.bakingSession.create({ data: sessionData() });
    await prisma.bakingSession.update({ where: { id }, data: { correctedBySessionId: first.id } });
    await expect(
      prisma.$executeRaw`UPDATE baking_sessions SET corrected_by_session_id = ${second.id} WHERE id = ${id}`,
    ).rejects.toThrow(/A reversed baking session can't be edited/);
    await expect(
      prisma.$executeRaw`UPDATE baking_sessions SET corrected_by_session_id = id WHERE id = ${second.id}`,
    ).rejects.toThrow(/baking_sessions_inputs_check/);
  });
});

describe("baking_session_items", () => {
  it.each([
    ["no cookies", { cookiesProduced: 0, doughG: "0" }],
    ["too many cookies", { cookiesProduced: 100001, doughG: "5000050" }],
    ["negative waste", { wasteCount: -1 }],
    ["more waste than cookies", { wasteCount: 13 }],
    ["a weight of 0", { cookieWeightG: "0", doughG: "0" }],
    ["a dough that isn't cookies × weight", { doughG: "601" }],
    ["a factor of 0", { factor: "0" }],
    ["a negative sort order", { sortOrder: -1 }],
  ])("rejects %s", async (_, overrides) => {
    const session = await prisma.bakingSession.create({ data: sessionData() });
    await expect(
      prisma.bakingSessionItem.create({
        data: { ...itemData(overrides), bakingSessionId: session.id },
      }),
    ).rejects.toThrow(/baking_session_items_inputs_check/);
  });

  it("allows waste equal to cookies produced", async () => {
    const session = await prisma.bakingSession.create({ data: sessionData() });
    await prisma.bakingSessionItem.create({
      data: { ...itemData({ wasteCount: 12 }), bakingSessionId: session.id },
    });
  });

  it("takes each recipe version once per session, and two versions of one type", async () => {
    const { id } = await draft();
    await expect(
      prisma.bakingSessionItem.create({
        data: { ...itemData({ sortOrder: 1 }), bakingSessionId: id },
      }),
    ).rejects.toThrow(/baking_session_id_recipe_version_id/);
    await expect(
      prisma.bakingSessionItem.create({
        data: { ...itemData({ recipeVersionId: versionIds[1] }), bakingSessionId: id },
      }),
    ).rejects.toThrow(/baking_session_id_sort_order/);
    await prisma.bakingSessionItem.create({
      data: { ...itemData({ recipeVersionId: versionIds[1], sortOrder: 1 }), bakingSessionId: id },
    });
  });

  it("keeps confirm-time costs all set or all empty", async () => {
    const session = await prisma.bakingSession.create({ data: sessionData() });
    await expect(
      prisma.bakingSessionItem.create({
        data: { ...itemData({ ingredientCost: "180" }), bakingSessionId: session.id },
      }),
    ).rejects.toThrow(/baking_session_items_costs_check/);
  });

  it("changes only while its session is a draft, and never moves", async () => {
    const { id, itemId } = await draft();
    const other = await prisma.bakingSession.create({ data: sessionData() });
    await prisma.bakingSessionItem.update({ where: { id: itemId }, data: { wasteCount: 1 } });
    await expect(
      prisma.$executeRaw`UPDATE baking_session_items SET baking_session_id = ${other.id} WHERE id = ${itemId}`,
    ).rejects.toThrow(/can't move to another session/);
    await cancel(id);
    for (const change of [
      prisma.$executeRaw`UPDATE baking_session_items SET waste_count = 2 WHERE id = ${itemId}`,
      prisma.$executeRaw`DELETE FROM baking_session_items WHERE id = ${itemId}`,
      prisma.$executeRaw`INSERT INTO baking_session_items (id, baking_session_id, recipe_version_id,
        sort_order, cookie_weight_g, cookies_produced, dough_g, factor, updated_at)
        VALUES (${randomUUID()}, ${id}, ${versionIds[1]}, 1, 50, 12, 600, 1, now())`,
    ]) {
      await expect(change).rejects.toThrow(/Only a draft session's items can change/);
    }
  });

  it("keeps the recipe version it used", async () => {
    await draft();
    await expect(
      prisma.$executeRaw`DELETE FROM recipe_versions WHERE id = ${versionIds[0]}`,
    ).rejects.toThrow(/immutable|foreign key/);
  });
});

describe("cost_snapshots for sessions", () => {
  it("replaces a draft's estimates, but never updates them", async () => {
    const { id, itemId } = await draft();
    await expect(
      prisma.$executeRaw`UPDATE cost_snapshots SET amount = 1 WHERE baking_session_id = ${id}`,
    ).rejects.toThrow(/cost_snapshots is append-only: UPDATE/);
    await prisma.costSnapshot.deleteMany({
      where: { OR: [{ bakingSessionId: id }, { bakingSessionItemId: itemId }] },
    });
    await prisma.costSnapshot.createMany({
      data: [
        { kind: "ESTIMATED", component: "OVEN", amount: "150", bakingSessionId: id },
        { ...estimate, amount: "200", bakingSessionItemId: itemId },
      ],
    });
    expect(await prisma.costSnapshot.count()).toBe(2);
  });

  it("allows one row per kind and component, and exactly one parent", async () => {
    const { id, itemId } = await draft();
    await expect(
      prisma.costSnapshot.create({ data: { ...estimate, component: "OVEN", bakingSessionId: id } }),
    ).rejects.toThrow(/baking_session_id_kind_component/);
    await expect(
      prisma.costSnapshot.create({ data: { ...estimate, bakingSessionItemId: itemId } }),
    ).rejects.toThrow(/baking_session_item_id_kind_component/);
    await expect(
      prisma.costSnapshot.create({
        data: { ...estimate, component: "OTHER", bakingSessionId: id, bakingSessionItemId: itemId },
      }),
    ).rejects.toThrow(/cost_snapshots_one_parent_check/);
  });

  it("takes ESTIMATED costs only while a draft, and ACTUAL ones only from the confirming transaction", async () => {
    const { id, itemId } = await draft();
    const actual = (client: Raw = prisma) =>
      client.$executeRaw`INSERT INTO cost_snapshots (id, kind, component, amount, baking_session_item_id)
        VALUES (${randomUUID()}, 'ACTUAL', 'INGREDIENT', 180, ${itemId})`;
    await expect(actual()).rejects.toThrow(/only by the transaction that confirms the session/);
    await prisma.$transaction(async (tx) => {
      await confirm(id, tx);
      await actual(tx);
    });
    // A later transaction can't add to them.
    await expect(actual()).rejects.toThrow(/only by the transaction that confirms the session/);
    await expect(
      prisma.$executeRaw`INSERT INTO cost_snapshots (id, kind, component, amount, baking_session_id)
        VALUES (${randomUUID()}, 'ESTIMATED', 'PACKAGING', 1, ${id})`,
    ).rejects.toThrow(/A confirmed session can't take estimated costs/);
    // The estimates are history now.
    await expect(
      prisma.$executeRaw`DELETE FROM cost_snapshots WHERE baking_session_item_id = ${itemId}`,
    ).rejects.toThrow(/cost_snapshots is append-only: DELETE/);
  });

  it("freezes a cancelled draft's estimates", async () => {
    const { id } = await draft();
    await cancel(id);
    await expect(
      prisma.$executeRaw`DELETE FROM cost_snapshots WHERE baking_session_id = ${id}`,
    ).rejects.toThrow(/cost_snapshots is append-only: DELETE/);
    await expect(
      prisma.$executeRaw`INSERT INTO cost_snapshots (id, kind, component, amount, baking_session_id)
        VALUES (${randomUUID()}, 'ESTIMATED', 'PACKAGING', 1, ${id})`,
    ).rejects.toThrow(/A cancelled session can't take estimated costs/);
  });
});

describe("baking_consumption", () => {
  async function movementId() {
    await buy(admin.id, { ingredientId: flour, newPackSize: "1000", pricePerPack: "300" });
    return (await prisma.stockMovement.findFirstOrThrow()).id;
  }

  function consume(itemId: string, stockMovementId: string, client: Raw = prisma) {
    return client.$executeRaw`INSERT INTO baking_consumption (id, baking_session_item_id,
      ingredient_id, scaled_qty, deducted_qty, unit_cost, cost, stock_movement_id)
      VALUES (${randomUUID()}, ${itemId}, ${flour}, 600, 600, 0.3, 180, ${stockMovementId})`;
  }

  it("is recorded only by the confirming transaction, once per movement, and never changes", async () => {
    const { id, itemId } = await draft();
    const movement = await movementId();
    await expect(consume(itemId, movement)).rejects.toThrow(
      /Consumption is recorded only by the transaction that confirms the session/,
    );
    await expect(
      prisma.$transaction(async (tx) => {
        await confirm(id, tx);
        await consume(itemId, movement, tx);
        await consume(itemId, movement, tx);
      }),
    ).rejects.toThrow(/stock_movement_id|ingredient_id/);
    await prisma.$transaction(async (tx) => {
      await confirm(id, tx);
      await consume(itemId, movement, tx);
    });
    await expect(consume(itemId, movement)).rejects.toThrow(
      /Consumption is recorded only by the transaction that confirms the session/,
    );
    for (const change of [
      prisma.$executeRaw`UPDATE baking_consumption SET cost = 1`,
      prisma.$executeRaw`DELETE FROM baking_consumption`,
    ]) {
      await expect(change).rejects.toThrow(/baking_consumption is append-only/);
    }
  });

  it("needs positive quantities and non-negative costs", async () => {
    const { id, itemId } = await draft();
    const stockMovementId = await movementId();
    await expect(
      prisma.$transaction(async (tx) => {
        await confirm(id, tx);
        await tx.bakingConsumption.create({
          data: {
            bakingSessionItemId: itemId,
            ingredientId: flour,
            scaledQty: "0",
            deductedQty: "0",
            unitCost: "0.3",
            cost: "0",
            stockMovementId,
          },
        });
      }),
    ).rejects.toThrow(/baking_consumption_amounts_check/);
  });
});
