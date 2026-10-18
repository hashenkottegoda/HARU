// M7 task T7.2: draft baking sessions (ARCH §4.9, §4.10, §6.2, §6.4): create, update with
// optimistic locking, cancel, ESTIMATED snapshots, the oven rate snapshot, and no stock movements.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/features/baking/actions";
import {
  createDraftSchema,
  updateDraftSchema,
  type CreateDraftFormInput,
} from "@/features/baking/schemas";
import { cancelDraft, createDraft, updateDraft } from "@/features/baking/service";
import { createCookieType, setCookieTypeArchived } from "@/features/recipes/service";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin, redirectTarget, signIn, useCookie } from "../../helpers/auth";
import { buy, makeIngredient, makeOption } from "../../helpers/inventory";
import { cookieTypeInput } from "../../helpers/recipes";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prisma = createTestPrisma();
let admin: { id: string; email: string };
let flour: string;
let eggs: string;
/** 550 g flour + 1 egg = 600 g, 12 × 50 g. */
let plan: string;
/** 900 g flour, 12 × 75 g. */
let large: string;

beforeAll(async () => {
  admin = await newAdmin({ name: "Baker" });
});
beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, recipe_calculations, cost_snapshots, baking_sessions, baking_session_items, baking_consumption, ingredients, purchase_options, ingredient_purchases, stock_movements, settings CASCADE`;
  await setOvenRate("150.0000");
  flour = await makeIngredient(admin.id, { name: "Flour", category: "FLOUR_GRAIN" });
  eggs = await makeIngredient(admin.id, {
    name: "Eggs",
    category: "EGG",
    baseUnit: "PIECE",
    gramsPerUnit: "50",
  });
  // Flour Rs. 0.80/g in stock; eggs Rs. 60 each from a pack price only (none in stock).
  await buy(admin.id, { ingredientId: flour, newPackSize: "5000", pricePerPack: "4000" });
  await makeOption(admin.id, eggs, { packSize: "10", packUnit: "piece", latestPrice: "600" });
  plan = await cookieType("Plan Example", [
    { ingredientId: flour, qty: "550", unit: "g" },
    { ingredientId: eggs, qty: "1", unit: "piece" },
  ]);
  large = await cookieType("Large", [{ ingredientId: flour, qty: "900", unit: "g" }], "75");
});
afterAll(async () => {
  await prisma.$disconnect();
});

function setOvenRate(value: string) {
  return prisma.setting.upsert({
    where: { key: "oven_rate_lkr_per_hour" },
    create: { key: "oven_rate_lkr_per_hour", value, updatedById: admin.id },
    update: { value },
  });
}

async function cookieType(
  name: string,
  lines: Parameters<typeof cookieTypeInput>[0],
  standardCookieWeightG = "50",
) {
  const result = await createCookieType(
    cookieTypeInput(lines, { name, standardCookieWeightG }),
    admin.id,
  );
  return unwrap(result).versionId;
}

function unwrap<T>(result: { ok: true; data: T } | { ok: false; code: string; message: string }) {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.data;
}

type Item = CreateDraftFormInput["items"][number];
const item = (recipeVersionId: string, overrides: Partial<Item> = {}): Item => ({
  recipeVersionId,
  cookieWeightG: "50",
  cookiesProduced: "12",
  wasteCount: "0",
  ...overrides,
});

function draftForm(overrides: Partial<CreateDraftFormInput> = {}): CreateDraftFormInput {
  return {
    idempotencyKey: randomUUID(),
    bakedOn: "2026-10-18",
    ovenHours: "1",
    ovenMinutes: "30",
    items: [item(plan), item(large, { cookieWeightG: "75" })],
    ...overrides,
  };
}

async function create(overrides: Partial<CreateDraftFormInput> = {}) {
  return unwrap(await createDraft(createDraftSchema.parse(draftForm(overrides)), admin.id));
}

/** The stored ESTIMATED snapshots, as [component, amount, per cookie] per item and the session. */
async function snapshots(sessionId: string) {
  const session = await prisma.bakingSession.findUniqueOrThrow({
    where: { id: sessionId },
    include: {
      costSnapshots: { orderBy: { component: "asc" } },
      items: {
        orderBy: { sortOrder: "asc" },
        include: { costSnapshots: { orderBy: { component: "asc" } } },
      },
    },
  });
  const rows = (list: typeof session.costSnapshots) =>
    list.map((s) => [s.kind, s.component, s.amount.toString(), s.perCookie?.toString()]);
  return {
    session,
    sessionRows: rows(session.costSnapshots),
    itemRows: session.items.map((i) => rows(i.costSnapshots)),
  };
}

describe("createDraft", () => {
  it("splits the oven by raw dough weight (G-07) and stores the estimates", async () => {
    const before = await prisma.stockMovement.count();
    const { sessionId, lockVersion } = await create({
      notes: "Two trays",
      ovenTemperatureC: "180",
    });
    expect(lockVersion).toBe(0);
    const { session, sessionRows, itemRows } = await snapshots(sessionId);
    expect(session).toMatchObject({
      status: "DRAFT",
      ovenMinutes: 90,
      ovenTemperatureC: 180,
      preheatMinutes: null,
      notes: "Two trays",
      createdById: admin.id,
      ovenCost: null,
      totalCost: null,
    });
    expect(session.ovenRateSnapshot.toString()).toBe("150");
    expect(
      session.items.map((i) => [i.sortOrder, i.doughG.toString(), i.factor.toString()]),
    ).toEqual([
      [0, "600", "1"],
      [1, "900", "1"],
    ]);
    // 550 g × 0.80 + 1 egg × 60 = 500; 900 g × 0.80 = 720. Oven 90 min × Rs. 150 = 225.
    expect(itemRows).toEqual([
      [
        ["ESTIMATED", "INGREDIENT", "500", "41.6667"],
        ["ESTIMATED", "OVEN", "90", "7.5"],
      ],
      [
        ["ESTIMATED", "INGREDIENT", "720", "60"],
        ["ESTIMATED", "OVEN", "135", "11.25"],
      ],
    ]);
    expect(sessionRows).toEqual([
      ["ESTIMATED", "INGREDIENT", "1220", "50.8333"],
      ["ESTIMATED", "OVEN", "225", "9.375"],
    ]);
    expect(session.costSnapshots.map((s) => s.meta)).toEqual([
      { complete: true },
      { minutes: 90, ovenRate: "150" },
    ]);
    expect(await prisma.stockMovement.count()).toBe(before);
  });

  it("gives the leftover 0.0001 to the first of three equal doughs (G-08)", async () => {
    const third = await cookieType("Third", [{ ingredientId: flour, qty: "600", unit: "g" }]);
    // 40 min × Rs. 150 = Rs. 100.
    const { sessionId } = await create({
      ovenHours: "0",
      ovenMinutes: "40",
      items: [item(plan), item(large, { cookieWeightG: "50" }), item(third)],
    });
    const { itemRows } = await snapshots(sessionId);
    expect(itemRows.map((rows) => rows[1]?.[2])).toEqual(["33.3334", "33.3333", "33.3333"]);
  });

  it("gives a single cookie type all of the oven (G-09)", async () => {
    const { sessionId } = await create({ ovenHours: "0", ovenMinutes: "45", items: [item(plan)] });
    const { itemRows, sessionRows } = await snapshots(sessionId);
    expect(itemRows[0]?.[1]?.[2]).toBe("112.5");
    expect(sessionRows[1]?.[2]).toBe("112.5");
  });

  it("costs per cookie produced, waste included (G-11)", async () => {
    // 24 × 50 g: 1,100 g flour × 0.80 + 2 eggs × 60 = Rs. 1,000; oven Rs. 225; 2 wasted.
    const { sessionId } = await create({
      items: [item(plan, { cookiesProduced: "24", wasteCount: "2" })],
    });
    const { session, sessionRows } = await snapshots(sessionId);
    expect(session.items[0]?.wasteCount).toBe(2);
    expect(sessionRows).toEqual([
      ["ESTIMATED", "INGREDIENT", "1000", "41.6667"],
      ["ESTIMATED", "OVEN", "225", "9.375"],
    ]);
  });

  it("allows 0 oven minutes and flags missing prices as incomplete", async () => {
    const sugar = await makeIngredient(admin.id, { name: "Sugar" });
    const unpriced = await cookieType("Unpriced", [{ ingredientId: sugar, qty: "600", unit: "g" }]);
    const { sessionId } = await create({
      ovenHours: "0",
      ovenMinutes: "0",
      items: [item(plan), item(unpriced)],
    });
    const { session, sessionRows, itemRows } = await snapshots(sessionId);
    expect(sessionRows[1]?.[2]).toBe("0");
    expect(itemRows[1]?.[0]?.[2]).toBe("0");
    expect(session.items[1]?.costSnapshots[0]?.meta).toEqual({ complete: false });
    expect(session.costSnapshots[0]?.meta).toEqual({ complete: false });
  });

  it("returns the first draft for a repeated form key and refuses a reused one", async () => {
    const form = draftForm();
    const [a, b] = await Promise.all([
      createDraft(createDraftSchema.parse(form), admin.id),
      createDraft(createDraftSchema.parse(form), admin.id),
    ]);
    expect(unwrap(a)).toEqual(unwrap(b));
    expect(await prisma.bakingSession.count()).toBe(1);
    expect(
      await createDraft(createDraftSchema.parse({ ...form, ovenMinutes: "45" }), admin.id),
    ).toMatchObject({ ok: false, code: "FORM_REUSED" });
  });

  it("refuses archived cookie types and unknown versions, with the item's field", async () => {
    const recipe = await prisma.recipeVersion.findUniqueOrThrow({ where: { id: large } });
    unwrap(await setCookieTypeArchived(recipe.recipeId, true));
    const result = await createDraft(
      createDraftSchema.parse(draftForm({ items: [item(plan), item(large), item(randomUUID())] })),
      admin.id,
    );
    expect(result).toMatchObject({
      ok: false,
      code: "VERSION_UNAVAILABLE",
      fieldErrors: {
        "items.1.recipeVersionId": [expect.stringMatching(/archived/)],
        "items.2.recipeVersionId": [expect.stringMatching(/no longer exists/)],
      },
    });
    expect(await prisma.bakingSession.count()).toBe(0);
  });
});

describe("updateDraft", () => {
  it("replaces the items and estimates, and bumps the lock version", async () => {
    const { sessionId } = await create();
    const saved = unwrap(
      await updateDraft(
        updateDraftSchema.parse({
          ...draftForm({
            ovenHours: "0",
            ovenMinutes: "45",
            items: [item(large, { cookieWeightG: "75" })],
          }),
          sessionId,
          lockVersion: 0,
        }),
      ),
    );
    expect(saved).toEqual({ sessionId, lockVersion: 1 });
    const { session, itemRows, sessionRows } = await snapshots(sessionId);
    expect(session.ovenMinutes).toBe(45);
    expect(session.items.map((i) => i.recipeVersionId)).toEqual([large]);
    expect(itemRows).toEqual([
      [
        ["ESTIMATED", "INGREDIENT", "720", "60"],
        ["ESTIMATED", "OVEN", "112.5", "9.375"],
      ],
    ]);
    expect(sessionRows[1]?.[2]).toBe("112.5");
    expect(await prisma.costSnapshot.count()).toBe(4);
  });

  it("keeps the oven rate the draft was created with", async () => {
    const { sessionId } = await create({ items: [item(plan)] });
    await setOvenRate("300.0000");
    unwrap(
      await updateDraft(
        updateDraftSchema.parse({
          ...draftForm({ items: [item(plan)] }),
          sessionId,
          lockVersion: 0,
        }),
      ),
    );
    const { session, sessionRows } = await snapshots(sessionId);
    expect(session.ovenRateSnapshot.toString()).toBe("150");
    expect(sessionRows[1]?.[2]).toBe("225");
    // A new draft takes the new rate.
    const fresh = await snapshots((await create({ items: [item(plan)] })).sessionId);
    expect(fresh.sessionRows[1]?.[2]).toBe("450");
  });

  it("refuses a stale edit and changes nothing", async () => {
    const { sessionId } = await create();
    const form = { ...draftForm({ items: [item(plan)] }), sessionId };
    unwrap(await updateDraft(updateDraftSchema.parse({ ...form, lockVersion: 0 })));
    const before = await snapshots(sessionId);
    expect(
      await updateDraft(updateDraftSchema.parse({ ...form, ovenMinutes: "10", lockVersion: 0 })),
    ).toMatchObject({ ok: false, code: "STALE", message: expect.stringMatching(/Reload/) });
    expect(await snapshots(sessionId)).toEqual(before);
  });

  it("keeps an item whose cookie type was archived after it was added", async () => {
    const { sessionId } = await create();
    const recipe = await prisma.recipeVersion.findUniqueOrThrow({ where: { id: large } });
    unwrap(await setCookieTypeArchived(recipe.recipeId, true));
    expect(
      await updateDraft(updateDraftSchema.parse({ ...draftForm(), sessionId, lockVersion: 0 })),
    ).toMatchObject({ ok: true });
  });

  it("refuses unknown sessions", async () => {
    expect(
      await updateDraft(
        updateDraftSchema.parse({ ...draftForm(), sessionId: randomUUID(), lockVersion: 0 }),
      ),
    ).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });
});

describe("cancelDraft", () => {
  it("cancels once, keeps the session read-only and consumes nothing", async () => {
    const before = await prisma.stockMovement.count();
    const { sessionId } = await create();
    expect(await cancelDraft({ sessionId, lockVersion: 0 }, admin.id)).toEqual({
      ok: true,
      data: { sessionId, lockVersion: 1 },
    });
    // A second click is fine; an edit isn't.
    expect(await cancelDraft({ sessionId, lockVersion: 0 }, admin.id)).toMatchObject({ ok: true });
    expect(
      await updateDraft(updateDraftSchema.parse({ ...draftForm(), sessionId, lockVersion: 1 })),
    ).toMatchObject({ ok: false, code: "NOT_DRAFT", message: expect.stringMatching(/cancelled/) });
    const session = await prisma.bakingSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session).toMatchObject({ status: "CANCELLED", cancelledById: admin.id });
    expect(await prisma.stockMovement.count()).toBe(before);
  });

  it("says a cancelled session isn't a draft before checking its cookie types", async () => {
    const { sessionId } = await create({ items: [item(plan)] });
    unwrap(await cancelDraft({ sessionId, lockVersion: 0 }, admin.id));
    const recipe = await prisma.recipeVersion.findUniqueOrThrow({ where: { id: large } });
    unwrap(await setCookieTypeArchived(recipe.recipeId, true));
    expect(
      await updateDraft(updateDraftSchema.parse({ ...draftForm(), sessionId, lockVersion: 1 })),
    ).toMatchObject({ ok: false, code: "NOT_DRAFT" });
  });

  it("refuses a stale cancel and an unknown session", async () => {
    const { sessionId } = await create();
    unwrap(
      await updateDraft(updateDraftSchema.parse({ ...draftForm(), sessionId, lockVersion: 0 })),
    );
    expect(await cancelDraft({ sessionId, lockVersion: 0 }, admin.id)).toMatchObject({
      ok: false,
      code: "STALE",
    });
    expect(await cancelDraft({ sessionId: randomUUID(), lockVersion: 0 }, admin.id)).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    });
  });
});

describe("the baking actions", () => {
  it("ignore any totals the client sends and validate on the server", async () => {
    useCookie(await signIn(admin.email));
    const tampered = {
      ...draftForm({ items: [{ ...item(plan), ingredientCost: "1" } as Item] }),
      ovenRateSnapshot: "1",
      ovenCost: "0",
      status: "CONFIRMED",
    };
    const result = await actions.createBakingDraft(tampered);
    const { sessionId } = unwrap(result);
    const { session, sessionRows } = await snapshots(sessionId);
    expect(session.status).toBe("DRAFT");
    expect(session.ovenRateSnapshot.toString()).toBe("150");
    expect(sessionRows[1]?.[2]).toBe("225");

    expect(
      await actions.createBakingDraft(
        draftForm({ items: [item(plan, { cookiesProduced: "12", wasteCount: "13" })] }),
      ),
    ).toMatchObject({
      ok: false,
      code: "VALIDATION",
      fieldErrors: { "items.0.wasteCount": [expect.stringMatching(/more than the cookies/)] },
    });
    expect(
      await actions.createBakingDraft(draftForm({ items: [item(plan), item(plan)] })),
    ).toMatchObject({
      ok: false,
      code: "VALIDATION",
      fieldErrors: { "items.1.recipeVersionId": [expect.stringMatching(/already in the session/)] },
    });
    expect(
      await actions.updateBakingDraft({ ...draftForm(), sessionId, lockVersion: 0 }),
    ).toMatchObject({ ok: true, data: { lockVersion: 1 } });
    expect(await actions.cancelBakingDraft({ sessionId, lockVersion: 1 })).toMatchObject({
      ok: true,
    });

    useCookie(null);
    const error = await actions.createBakingDraft(draftForm()).then(
      () => null,
      (e: unknown) => e,
    );
    expect(redirectTarget(error)).toBe("/login");
    expect(await prisma.bakingSession.count()).toBe(1);
  });
});
