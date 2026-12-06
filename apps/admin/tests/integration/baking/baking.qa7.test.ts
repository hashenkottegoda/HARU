// QA M7 (independent): draft baking sessions against the plan (§7, §13) and ARCH §4.8–§4.10,
// §5.2, §6.2, §6.4, D-44, D-45. Expected numbers are computed by hand in the comments.
// Covers: stored and viewed goldens, zero stock effect, rate snapshot, concurrency (parallel
// saves, save vs cancel, parallel creates), archived versions, authorization, tampering, DB
// guards and failure paths that must leave no partial writes.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/features/baking/actions";
import { getSession, listSessions } from "@/features/baking/queries";
import {
  createDraftSchema,
  updateDraftSchema,
  type CreateDraftFormInput,
} from "@/features/baking/schemas";
import { cancelDraft, createDraft, updateDraft } from "@/features/baking/service";
import {
  createCookieType,
  saveRecipeVersion,
  setCookieTypeArchived,
  setRecipeVersionArchived,
} from "@/features/recipes/service";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin, redirectTarget, signIn, useCookie } from "../../helpers/auth";
import { buy, expectLedgerReplays, makeIngredient, makeOption } from "../../helpers/inventory";
import { cookieTypeInput, versionInput } from "../../helpers/recipes";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prisma = createTestPrisma();
let admin: { id: string; email: string };
let other: { id: string; email: string };
let flour: string;
let eggs: string;
/** 550 g flour + 1 egg (50 g) = 600 g base. Flour Rs. 0.80/g (WAC), egg Rs. 60 (pack price). */
let plan: string;
/** 900 g flour = 900 g base. */
let large: string;

beforeAll(async () => {
  admin = await newAdmin({ name: "QA Baker" });
  other = await newAdmin({ name: "Second Admin" });
});
beforeEach(async () => {
  useCookie(null);
  await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, recipe_calculations, cost_snapshots, baking_sessions, baking_session_items, baking_consumption, ingredients, purchase_options, ingredient_purchases, stock_movements, settings CASCADE`;
  await setOvenRate("150.0000");
  flour = await makeIngredient(admin.id, { name: "Flour", category: "FLOUR_GRAIN" });
  eggs = await makeIngredient(admin.id, {
    name: "Eggs",
    category: "EGG",
    baseUnit: "PIECE",
    gramsPerUnit: "50",
  });
  // 5,000 g for Rs. 4,000 → WAC Rs. 0.80/g. Eggs: 10 for Rs. 600 → Rs. 60 each, none in stock.
  await buy(admin.id, { ingredientId: flour, newPackSize: "5000", pricePerPack: "4000" });
  await makeOption(admin.id, eggs, { packSize: "10", packUnit: "piece", latestPrice: "600" });
  plan = await cookieType("QA Plan", [
    { ingredientId: flour, qty: "550", unit: "g" },
    { ingredientId: eggs, qty: "1", unit: "piece" },
  ]);
  large = await cookieType("QA Large", [{ ingredientId: flour, qty: "900", unit: "g" }], "75");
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

function unwrap<T>(result: { ok: true; data: T } | { ok: false; code: string; message: string }) {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.data;
}

async function cookieType(
  name: string,
  lines: Parameters<typeof cookieTypeInput>[0],
  standardCookieWeightG = "50",
) {
  return unwrap(
    await createCookieType(cookieTypeInput(lines, { name, standardCookieWeightG }), admin.id),
  ).versionId;
}

async function recipeOf(versionId: string) {
  return (await prisma.recipeVersion.findUniqueOrThrow({ where: { id: versionId } })).recipeId;
}

type Item = CreateDraftFormInput["items"][number];
const item = (recipeVersionId: string, overrides: Partial<Item> = {}): Item => ({
  recipeVersionId,
  cookieWeightG: "50",
  cookiesProduced: "12",
  wasteCount: "0",
  ...overrides,
});

function form(overrides: Partial<CreateDraftFormInput> = {}): CreateDraftFormInput {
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
  return unwrap(await createDraft(createDraftSchema.parse(form(overrides)), admin.id));
}

function update(
  sessionId: string,
  lockVersion: number,
  overrides: Partial<CreateDraftFormInput> = {},
) {
  return updateDraft(updateDraftSchema.parse({ ...form(overrides), sessionId, lockVersion }));
}

/** Everything a draft save writes, as plain values, to compare before/after. */
async function state(sessionId: string) {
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
  return JSON.parse(
    JSON.stringify({
      ...session,
      updatedAt: undefined,
      costSnapshots: session.costSnapshots.map((s) => ({
        ...s,
        id: undefined,
        capturedAt: undefined,
      })),
      items: session.items.map((i) => ({
        ...i,
        id: undefined,
        createdAt: undefined,
        updatedAt: undefined,
        costSnapshots: i.costSnapshots.map((s) => ({
          ...s,
          id: undefined,
          bakingSessionItemId: undefined,
          capturedAt: undefined,
        })),
      })),
    }),
  ) as Record<string, unknown>;
}

const amounts = (rows: { component: string; amount: { toString(): string } }[]) =>
  Object.fromEntries(rows.map((row) => [row.component, row.amount.toString()]));

async function inventorySnapshot() {
  const rows = await prisma.ingredient.findMany({
    orderBy: { id: "asc" },
    select: { id: true, stockQty: true, avgUnitCost: true },
  });
  return {
    ingredients: rows.map((r) => [r.id, r.stockQty.toFixed(4), r.avgUnitCost?.toFixed(8) ?? null]),
    movements: await prisma.stockMovement.count(),
    consumption: await prisma.bakingConsumption.count(),
  };
}

// ---------------------------------------------------------------------------------------------

describe("QA7 estimates stored and viewed (G-03, G-07, G-08, G-11)", () => {
  it("G-07: two types share Rs. 225 as 90 + 135 in snapshots and in the session view", async () => {
    // plan: 12 × 50 g = 600 g; 550 g × 0.80 + 1 egg × 60 = 500. large: 12 × 75 g = 900 g;
    // 900 × 0.80 = 720. Oven 90 min × 150 / 60 = 225 → 600:900 → 90 + 135.
    const { sessionId } = await create();
    const view = await getSession(sessionId);
    expect(view?.items.map((i) => [i.ingredientCost, i.ovenCost, i.totalCost])).toEqual([
      ["500", "90", "590"],
      ["720", "135", "855"],
    ]);
    // per cookie: 590 / 12 = 49.1666…, 855 / 12 = 71.25
    expect(new Set(view?.items.map((i) => i.costPerCookie.slice(0, 7)))).toEqual(
      new Set(["49.1666", "71.25"]),
    );
    expect(view?.totals).toMatchObject({
      doughG: "1500",
      cookiesProduced: 24,
      saleableCount: 24,
      ingredientCost: "1220",
      ovenCost: "225",
      totalCost: "1445",
    });
    // 1,445 / 24 = 60.208333…
    expect(view?.totals.costPerCookie?.startsWith("60.208333")).toBe(true);
    expect(view?.ovenRateSnapshot).toBe("150");
  });

  it("stores a non-tie largest-remainder split that adds up to the session oven cost", async () => {
    // Oven 40 min = Rs. 100 over 100 g : 200 g : 400 g → 14.2857 + 28.5714 + 57.1429.
    const small = await cookieType("QA 100", [{ ingredientId: flour, qty: "100", unit: "g" }]);
    const mid = await cookieType("QA 200", [{ ingredientId: flour, qty: "200", unit: "g" }]);
    const big = await cookieType("QA 400", [{ ingredientId: flour, qty: "400", unit: "g" }]);
    const { sessionId } = await create({
      ovenHours: "0",
      ovenMinutes: "40",
      items: [
        item(small, { cookiesProduced: "2" }),
        item(mid, { cookiesProduced: "4" }),
        item(big, { cookiesProduced: "8" }),
      ],
    });
    const saved = await prisma.bakingSession.findUniqueOrThrow({
      where: { id: sessionId },
      include: {
        costSnapshots: true,
        items: { orderBy: { sortOrder: "asc" }, include: { costSnapshots: true } },
      },
    });
    expect(saved.items.map((i) => amounts(i.costSnapshots).OVEN)).toEqual([
      "14.2857",
      "28.5714",
      "57.1429",
    ]);
    expect(amounts(saved.costSnapshots).OVEN).toBe("100");
  });

  it("G-03: costs a fractional egg as a whole one (12 × 70 g → 1.4 eggs → 2 × Rs. 60)", async () => {
    // flour 550 × 840/600 = 770 g × 0.80 = 616; eggs ceil(1.4) = 2 × 60 = 120 → 736.
    const { sessionId } = await create({
      ovenHours: "0",
      ovenMinutes: "0",
      items: [item(plan, { cookieWeightG: "70" })],
    });
    const view = await getSession(sessionId);
    expect(view?.items[0]).toMatchObject({ ingredientCost: "736", factor: "1.4", doughG: "840" });
  });

  it("G-11 in the view: Rs. 1,000 + Rs. 225 over 24 produced (2 wasted)", async () => {
    // 24 × 50 g = 1,200 g: flour 1,100 g × 0.80 = 880 + 2 eggs × 60 = 120 → 1,000.
    const { sessionId } = await create({
      items: [item(plan, { cookiesProduced: "24", wasteCount: "2" })],
    });
    const view = await getSession(sessionId);
    expect(view?.totals.totalCost).toBe("1225");
    expect(view?.totals.saleableCount).toBe(22);
    // 1225 / 24 = 51.0416666…; 1225 / 22 = 55.6818181…
    expect(view?.totals.costPerCookie?.slice(0, 8)).toBe("51.04166");
    expect(view?.totals.costPerSaleable?.slice(0, 8)).toBe("55.68181");
    const [row] = await listSessions();
    expect(row?.costPerCookie?.slice(0, 8)).toBe("51.04166");
    expect(row?.costIsEstimate).toBe(true);
  });
});

describe("QA7 drafts never touch stock", () => {
  it("create, two edits, cancel and a refused save leave stock, WAC and the ledger unchanged", async () => {
    const before = await inventorySnapshot();
    const { sessionId } = await create();
    unwrap(await update(sessionId, 0, { items: [item(plan, { cookiesProduced: "48" })] }));
    unwrap(await update(sessionId, 1, { items: [item(large, { cookieWeightG: "75" })] }));
    expect((await update(sessionId, 0)).ok).toBe(false);
    unwrap(await cancelDraft({ sessionId, lockVersion: 2 }, admin.id));
    // A second draft that asks for far more than is in stock (flour 5,000 g) still saves.
    unwrap(
      await createDraft(
        createDraftSchema.parse(form({ items: [item(large, { cookiesProduced: "1000" })] })),
        admin.id,
      ),
    );
    expect(await inventorySnapshot()).toEqual(before);
    await expectLedgerReplays(prisma);
  });
});

describe("QA7 the oven rate snapshot", () => {
  it("keeps the creation rate through edits and cancel, while a new draft takes the new rate", async () => {
    const { sessionId } = await create({ items: [item(plan)] });
    await setOvenRate("200.0000");
    unwrap(await update(sessionId, 0, { ovenHours: "2", ovenMinutes: "0", items: [item(plan)] }));
    let saved = await prisma.bakingSession.findUniqueOrThrow({
      where: { id: sessionId },
      include: { costSnapshots: true },
    });
    // 120 min × 150 = 300 (not 400 at the new rate).
    expect(saved.ovenRateSnapshot.toString()).toBe("150");
    expect(amounts(saved.costSnapshots).OVEN).toBe("300");
    expect(saved.costSnapshots.find((s) => s.component === "OVEN")?.meta).toEqual({
      minutes: 120,
      ovenRate: "150",
    });
    await setOvenRate("100.0000");
    unwrap(await cancelDraft({ sessionId, lockVersion: 1 }, admin.id));
    saved = await prisma.bakingSession.findUniqueOrThrow({
      where: { id: sessionId },
      include: { costSnapshots: true },
    });
    expect(saved.ovenRateSnapshot.toString()).toBe("150");
    expect(amounts(saved.costSnapshots).OVEN).toBe("300");
    const fresh = await getSession((await create({ items: [item(plan)] })).sessionId);
    // 90 min × 100 = 150.
    expect(fresh?.ovenRateSnapshot).toBe("100");
    expect(fresh?.totals.ovenCost).toBe("150");
  });

  it("a client can't send its own oven rate", async () => {
    useCookie(await signIn(admin.email));
    const result = await actions.createBakingDraft({
      ...form({ items: [item(plan)] }),
      ovenRate: "1",
      ovenRateSnapshot: "1",
    });
    const view = await getSession(unwrap(result).sessionId);
    expect(view?.ovenRateSnapshot).toBe("150");
    expect(view?.totals.ovenCost).toBe("225");
  });
});

describe("QA7 optimistic locking and concurrency", () => {
  it("five parallel saves on lock version 0: one wins, four are STALE, no mixed rows", async () => {
    const { sessionId } = await create();
    const minutes = ["5", "10", "15", "20", "25"];
    const results = await Promise.all(
      minutes.map((ovenMinutes) =>
        update(sessionId, 0, { ovenHours: "0", ovenMinutes, items: [item(plan)] }),
      ),
    );
    const winners = results.filter((r) => r.ok);
    expect(winners).toHaveLength(1);
    expect(results.filter((r) => !r.ok).map((r) => (r.ok ? "" : r.code))).toEqual([
      "STALE",
      "STALE",
      "STALE",
      "STALE",
    ]);
    const winner = minutes[results.findIndex((r) => r.ok)];
    const saved = await prisma.bakingSession.findUniqueOrThrow({
      where: { id: sessionId },
      include: { costSnapshots: true, items: { include: { costSnapshots: true } } },
    });
    expect(saved.lockVersion).toBe(1);
    expect(saved.ovenMinutes).toBe(Number(winner));
    expect(saved.items).toHaveLength(1);
    // The winner's oven cost: minutes × 150 / 60 = minutes × 2.5.
    expect(amounts(saved.costSnapshots).OVEN).toBe(String(Number(winner) * 2.5));
    expect(amounts(saved.items[0]?.costSnapshots ?? []).OVEN).toBe(String(Number(winner) * 2.5));
    // 1 item × 2 + session × 2.
    expect(await prisma.costSnapshot.count()).toBe(4);
    expect(await prisma.bakingSessionItem.count()).toBe(1);
  });

  it("a save racing a cancel on the same lock version: exactly one wins", async () => {
    for (let round = 0; round < 3; round += 1) {
      const { sessionId } = await create();
      const before = await state(sessionId);
      const [saved, cancelled] = await Promise.all([
        update(sessionId, 0, { items: [item(plan)] }),
        cancelDraft({ sessionId, lockVersion: 0 }, admin.id),
      ]);
      expect([saved.ok, cancelled.ok].filter(Boolean)).toHaveLength(1);
      const after = await prisma.bakingSession.findUniqueOrThrow({
        where: { id: sessionId },
        include: { items: true },
      });
      if (cancelled.ok) {
        expect(saved).toMatchObject({ ok: false, code: "NOT_DRAFT" });
        expect(after.status).toBe("CANCELLED");
        // The cancelled draft keeps its original two items and estimates.
        expect({
          ...(await state(sessionId)),
          status: "DRAFT",
          lockVersion: 0,
          cancelledAt: null,
          cancelledById: null,
        }).toEqual(before);
      } else {
        expect(cancelled).toMatchObject({ ok: false, code: "STALE" });
        expect(after).toMatchObject({ status: "DRAFT", lockVersion: 1 });
        expect(after.items).toHaveLength(1);
      }
    }
  });

  it("a stale save through the action says to reload and writes nothing", async () => {
    useCookie(await signIn(admin.email));
    const { sessionId } = await create();
    unwrap(await update(sessionId, 0, { items: [item(plan)] }));
    const before = await state(sessionId);
    const result = await actions.updateBakingDraft({
      ...form({ ovenMinutes: "5" }),
      sessionId,
      lockVersion: 0,
    });
    expect(result).toMatchObject({ ok: false, code: "STALE" });
    expect(result.ok ? "" : result.message).toMatch(/reload/i);
    // A future lock version is just as stale.
    expect(
      await actions.updateBakingDraft({ ...form(), sessionId, lockVersion: 99 }),
    ).toMatchObject({ ok: false, code: "STALE" });
    expect(await actions.cancelBakingDraft({ sessionId, lockVersion: 99 })).toMatchObject({
      ok: false,
      code: "STALE",
    });
    expect(await state(sessionId)).toEqual(before);
  });

  it("five parallel creates with one form key make one session and all return it", async () => {
    const input = createDraftSchema.parse(form());
    const results = await Promise.all(
      Array.from({ length: 5 }, () => createDraft(input, admin.id)),
    );
    const ids = new Set(results.map((r) => unwrap(r).sessionId));
    expect(ids.size).toBe(1);
    expect(await prisma.bakingSession.count()).toBe(1);
    expect(await prisma.bakingSessionItem.count()).toBe(2);
    expect(await prisma.costSnapshot.count()).toBe(6);
  });

  it("DEFECT QA7-1: a replayed form key that differs only in its notes or temperature is refused, not silently merged (D-45)", async () => {
    // D-45: "Create replays by form key (FORM_REUSED for other inputs)". A restored form whose
    // notes were changed must not return the old draft as if the new notes were saved.
    const first = form({ notes: "Batch A", ovenTemperatureC: "180" });
    unwrap(await createDraft(createDraftSchema.parse(first), admin.id));
    const changed = await createDraft(
      createDraftSchema.parse({ ...first, notes: "Batch B", ovenTemperatureC: "200" }),
      admin.id,
    );
    expect(changed).toMatchObject({ ok: false, code: "FORM_REUSED" });
  });
});

describe("QA7 archived cookie types and versions", () => {
  it("refuses an archived old version for a new draft, but a draft keeps one it already has", async () => {
    const recipeId = await recipeOf(plan);
    const v2 = unwrap(
      await saveRecipeVersion(
        versionInput(recipeId, plan, [{ ingredientId: flour, qty: "600", unit: "g" }]),
        admin.id,
      ),
    ).versionId;
    const { sessionId } = await create({ items: [item(plan)] });
    unwrap(await setRecipeVersionArchived(plan, true));

    // New drafts can't use v1.
    const refused = await createDraft(
      createDraftSchema.parse(form({ items: [item(plan)] })),
      admin.id,
    );
    expect(refused).toMatchObject({
      ok: false,
      code: "VERSION_UNAVAILABLE",
      fieldErrors: { "items.0.recipeVersionId": [expect.stringMatching(/archived/)] },
    });
    expect(await prisma.bakingSession.count()).toBe(1);

    // The existing draft keeps v1 and can add v2.
    unwrap(await update(sessionId, 0, { items: [item(plan), item(v2)] }));
    // Once v1 is removed from the draft, it can't be added back.
    unwrap(await update(sessionId, 1, { items: [item(v2)] }));
    expect(await update(sessionId, 2, { items: [item(v2), item(plan)] })).toMatchObject({
      ok: false,
      code: "VERSION_UNAVAILABLE",
    });
  });

  it("a draft that keeps an archived type can't smuggle in another archived type", async () => {
    const { sessionId } = await create({ items: [item(plan)] });
    unwrap(await setCookieTypeArchived(await recipeOf(plan), true));
    unwrap(await setCookieTypeArchived(await recipeOf(large), true));
    expect(
      await update(sessionId, 0, { items: [item(plan), item(large, { cookieWeightG: "75" })] }),
    ).toMatchObject({
      ok: false,
      code: "VERSION_UNAVAILABLE",
      fieldErrors: { "items.1.recipeVersionId": [expect.stringMatching(/archived/)] },
    });
    unwrap(await update(sessionId, 0, { items: [item(plan)] }));
  });

  it("an upper-case copy of a version id is not a way around one-item-per-version", async () => {
    useCookie(await signIn(admin.email));
    const result = await actions.createBakingDraft(
      form({ items: [item(plan), item(plan.toUpperCase())] }),
    );
    expect(result.ok).toBe(false);
    expect(await prisma.bakingSession.count()).toBe(0);
  });
});

describe("QA7 authorization", () => {
  it("every baking action redirects a signed-out caller to /login and writes nothing", async () => {
    const { sessionId } = await create();
    const before = await state(sessionId);
    useCookie(null);
    const calls = [
      () => actions.createBakingDraft(form()),
      () => actions.updateBakingDraft({ ...form({ ovenMinutes: "1" }), sessionId, lockVersion: 0 }),
      () => actions.cancelBakingDraft({ sessionId, lockVersion: 0 }),
      // Even invalid input must hit the guard first.
      () => actions.createBakingDraft("garbage"),
      () => actions.cancelBakingDraft(null),
    ];
    for (const call of calls) {
      const error = await call().then(
        () => null,
        (e: unknown) => e,
      );
      expect(redirectTarget(error)).toBe("/login");
    }
    // A forged cookie is no better.
    useCookie("better-auth.session_token=forged.value");
    const forged = await actions.cancelBakingDraft({ sessionId, lockVersion: 0 }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(redirectTarget(forged)).toBe("/login");
    expect(await prisma.bakingSession.count()).toBe(1);
    expect(await state(sessionId)).toEqual(before);
  });

  it("records the signed-in admin as the creator and the canceller", async () => {
    useCookie(await signIn(other.email));
    const { sessionId } = unwrap(
      await actions.createBakingDraft({ ...form(), createdById: admin.id }),
    );
    unwrap(await actions.cancelBakingDraft({ sessionId, lockVersion: 0, cancelledById: admin.id }));
    const saved = await prisma.bakingSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(saved).toMatchObject({ createdById: other.id, cancelledById: other.id });
  });
});

describe("QA7 input handling at the server", () => {
  it("refuses JS numbers, exponents and float-like strings in the action", async () => {
    useCookie(await signIn(admin.email));
    for (const bad of [
      { cookieWeightG: 50 },
      { cookieWeightG: "5e1" },
      { cookiesProduced: 12 },
      { cookiesProduced: "12.0" },
      { wasteCount: "-0" },
    ]) {
      const result = await actions.createBakingDraft(
        form({ items: [{ ...item(plan), ...bad } as unknown as Item] }),
      );
      expect(result, JSON.stringify(bad)).toMatchObject({ ok: false, code: "VALIDATION" });
    }
    expect(await prisma.bakingSession.count()).toBe(0);
  });

  it("keeps the baking day exactly at both ends of the allowed range", async () => {
    for (const bakedOn of ["2000-01-01", "2099-12-31", "2026-03-29"]) {
      const view = await getSession((await create({ bakedOn })).sessionId);
      expect(view?.bakedOn).toBe(bakedOn);
    }
    expect(await listSessions({ from: "2099-12-31", to: "2099-12-31" })).toHaveLength(1);
    expect(await listSessions({ from: "2027-01-01", to: "2026-01-01" })).toHaveLength(0);
  });

  it("keeps 4 dp weights exact: 7 × 33.3333 g = 233.3331 g of dough", async () => {
    const view = await getSession(
      (await create({ items: [item(plan, { cookiesProduced: "7", cookieWeightG: "33.3333" })] }))
        .sessionId,
    );
    expect(view?.items[0]?.doughG).toBe("233.3331");
    expect(view?.items[0]?.cookieWeightG).toBe("33.3333");
    // factor 233.3331 / 600 = 0.38888850 (10 dp, half-up)
    expect(view?.items[0]?.factor).toBe("0.3888885");
  });

  it("stores a 1,000-character note and notes with unicode exactly", async () => {
    const long = "é".repeat(1000);
    const view = await getSession((await create({ notes: long })).sessionId);
    expect(view?.notes).toBe(long);
  });

  it("DEFECT QA7-2: refuses a note with a NUL character cleanly instead of crashing", async () => {
    // Postgres text can't hold U+0000. The action should answer with a validation error, not throw.
    useCookie(await signIn(admin.email));
    const result = await actions
      .createBakingDraft(form({ notes: "tray\u0000 two" }))
      .catch((error: unknown) => ({ thrown: String(error).slice(0, 120) }));
    expect(result).toMatchObject({ ok: false });
    expect(await prisma.bakingSession.count()).toBe(0);
  });

  it("refuses a session too large for the money columns with TOO_LARGE, writing nothing", async () => {
    // Saffron at Rs. 1,000,000 per g; 100,000 × 10,000 g = 10^9 g of dough → Rs. 10^15.
    const saffron = await makeIngredient(admin.id, { name: "Saffron" });
    await buy(admin.id, { ingredientId: saffron, newPackSize: "1", pricePerPack: "1000000" });
    const rich = await cookieType("QA Rich", [{ ingredientId: saffron, qty: "600", unit: "g" }]);
    const result = await createDraft(
      createDraftSchema.parse(
        form({ items: [item(rich, { cookiesProduced: "100000", cookieWeightG: "10000" })] }),
      ),
      admin.id,
    );
    expect(result).toMatchObject({ ok: false, code: "TOO_LARGE" });
    expect(await prisma.bakingSession.count()).toBe(0);
  });

  it("DEFECT QA7-3: a save whose numbers fail a column check rolls back completely and answers cleanly", async () => {
    // A 10,000,000 g recipe baked as 1 × 0.0001 g: factor 10^-11 rounds to 0 at 10 dp, which the
    // items CHECK (factor > 0) refuses. The draft must keep its old rows, and the service should
    // answer with a failed result rather than throw.
    const huge = await cookieType("QA Huge", [{ ingredientId: flour, qty: "10000000", unit: "g" }]);
    const { sessionId } = await create();
    const before = await state(sessionId);
    const result = await update(sessionId, 0, {
      items: [item(huge, { cookiesProduced: "1", cookieWeightG: "0.0001" })],
    }).catch((error: unknown) => ({ thrown: String(error).slice(0, 160) }));
    expect(await state(sessionId)).toEqual(before);
    expect(result).toMatchObject({ ok: false });
  });
});

describe("QA7 database guards against direct writes", () => {
  async function confirmRaw(id: string) {
    await prisma.$executeRaw`UPDATE baking_sessions SET status = 'CONFIRMED', confirmed_at = now(),
      confirmed_by_id = ${admin.id}, confirmed_xact = pg_current_xact_id(), oven_cost = 225,
      ingredient_cost = 1220, total_cost = 1445,
      total_cookies = 24, cost_per_cookie = 60.2083 WHERE id = ${id}`;
  }

  it("a cancelled session's row, items and estimates can't be changed or removed", async () => {
    const { sessionId } = await create();
    unwrap(await cancelDraft({ sessionId, lockVersion: 0 }, admin.id));
    const [first] = await prisma.bakingSessionItem.findMany({
      where: { bakingSessionId: sessionId },
    });
    if (!first) throw new Error("no item");
    const attempts = [
      prisma.$executeRaw`UPDATE baking_sessions SET notes = 'edited' WHERE id = ${sessionId}`,
      prisma.$executeRaw`UPDATE baking_sessions SET oven_rate_snapshot = 1 WHERE id = ${sessionId}`,
      prisma.$executeRaw`UPDATE baking_sessions SET status = 'DRAFT', cancelled_at = NULL, cancelled_by_id = NULL WHERE id = ${sessionId}`,
      prisma.$executeRaw`DELETE FROM baking_sessions WHERE id = ${sessionId}`,
      prisma.$executeRaw`UPDATE baking_session_items SET waste_count = 1 WHERE id = ${first.id}`,
      prisma.$executeRaw`DELETE FROM cost_snapshots WHERE baking_session_item_id = ${first.id}`,
      prisma.$executeRaw`DELETE FROM cost_snapshots WHERE baking_session_id = ${sessionId}`,
      prisma.$executeRaw`UPDATE cost_snapshots SET amount = 0 WHERE baking_session_id = ${sessionId}`,
      prisma.$executeRaw`INSERT INTO cost_snapshots (id, kind, component, amount, baking_session_item_id, captured_at)
        VALUES (${randomUUID()}, 'ESTIMATED', 'PACKAGING', 1, ${first.id}, now())`,
      prisma.$executeRaw`INSERT INTO baking_session_items (id, baking_session_id, recipe_version_id, sort_order,
        cookie_weight_g, cookies_produced, waste_count, dough_g, factor, updated_at)
        VALUES (${randomUUID()}, ${sessionId}, ${large}, 5, 50, 1, 0, 50, 1, now())`,
    ];
    for (const attempt of attempts) await expect(attempt).rejects.toThrow();
    const view = await getSession(sessionId);
    expect(view).toMatchObject({ status: "CANCELLED", notes: null });
    expect(view?.totals.totalCost).toBe("1445");
  });

  it("a confirmed session's estimates and items are frozen; a draft can't take ACTUAL costs", async () => {
    const { sessionId } = await create();
    await expect(
      prisma.$executeRaw`INSERT INTO cost_snapshots (id, kind, component, amount, baking_session_id, captured_at)
        VALUES (${randomUUID()}, 'ACTUAL', 'PACKAGING', 1, ${sessionId}, now())`,
    ).rejects.toThrow();
    await confirmRaw(sessionId);
    const [first] = await prisma.bakingSessionItem.findMany({
      where: { bakingSessionId: sessionId },
    });
    if (!first) throw new Error("no item");
    for (const attempt of [
      prisma.$executeRaw`DELETE FROM cost_snapshots WHERE baking_session_id = ${sessionId} AND kind = 'ESTIMATED'`,
      prisma.$executeRaw`DELETE FROM baking_session_items WHERE id = ${first.id}`,
      prisma.$executeRaw`UPDATE baking_session_items SET cookies_produced = 1, dough_g = 50 WHERE id = ${first.id}`,
      prisma.$executeRaw`INSERT INTO cost_snapshots (id, kind, component, amount, baking_session_id, captured_at)
        VALUES (${randomUUID()}, 'ESTIMATED', 'PACKAGING', 1, ${sessionId}, now())`,
      prisma.$executeRaw`UPDATE baking_sessions SET baked_on = '2026-01-01' WHERE id = ${sessionId}`,
    ]) {
      await expect(attempt).rejects.toThrow();
    }
    // And the services refuse it as not a draft.
    expect(await update(sessionId, 0)).toMatchObject({ ok: false, code: "NOT_DRAFT" });
    expect(await cancelDraft({ sessionId, lockVersion: 0 }, admin.id)).toMatchObject({
      ok: false,
      code: "NOT_DRAFT",
    });
  });

  it("an item can't be re-parented into a cancelled session, nor a snapshot moved", async () => {
    const a = await create();
    const b = await create();
    unwrap(await cancelDraft({ sessionId: b.sessionId, lockVersion: 0 }, admin.id));
    const [itemA] = await prisma.bakingSessionItem.findMany({
      where: { bakingSessionId: a.sessionId },
    });
    if (!itemA) throw new Error("no item");
    await expect(
      prisma.$executeRaw`UPDATE baking_session_items SET baking_session_id = ${b.sessionId} WHERE id = ${itemA.id}`,
    ).rejects.toThrow();
    await expect(
      prisma.$executeRaw`UPDATE cost_snapshots SET baking_session_id = ${b.sessionId}
        WHERE baking_session_id = ${a.sessionId} AND component = 'OVEN'`,
    ).rejects.toThrow();
  });

  it("waste above produced and a duplicate version are refused by the database too", async () => {
    const { sessionId } = await create({ items: [item(plan)] });
    await expect(
      prisma.$executeRaw`INSERT INTO baking_session_items (id, baking_session_id, recipe_version_id, sort_order,
        cookie_weight_g, cookies_produced, waste_count, dough_g, factor, updated_at)
        VALUES (${randomUUID()}, ${sessionId}, ${large}, 1, 50, 12, 13, 600, 1, now())`,
    ).rejects.toThrow(/baking_session_items_inputs_check/);
    await expect(
      prisma.$executeRaw`INSERT INTO baking_session_items (id, baking_session_id, recipe_version_id, sort_order,
        cookie_weight_g, cookies_produced, waste_count, dough_g, factor, updated_at)
        VALUES (${randomUUID()}, ${sessionId}, ${plan}, 1, 50, 12, 0, 600, 1, now())`,
    ).rejects.toThrow();
    // The service, handed a duplicate that skipped the schema, writes nothing either.
    const parsed = createDraftSchema.parse(form({ items: [item(plan)] }));
    const duplicated = { ...parsed, items: [parsed.items[0], parsed.items[0]] } as typeof parsed;
    await createDraft(duplicated, admin.id).catch(() => null);
    expect(await prisma.bakingSession.count()).toBe(1);
  });
});
