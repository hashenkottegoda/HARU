// M7 task T7.3: the session list (status and date filters) and the session view, from the
// stored ESTIMATED snapshots (ARCH §4.9, §4.10).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getSession, getSessionEditorData, listSessions } from "@/features/baking/queries";
import { createDraftSchema, type CreateDraftFormInput } from "@/features/baking/schemas";
import { cancelDraft, createDraft } from "@/features/baking/service";
import {
  createCookieType,
  saveRecipeVersion,
  setCookieTypeArchived,
  setRecipeVersionArchived,
} from "@/features/recipes/service";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin } from "../../helpers/auth";
import { buy, makeIngredient, makeOption } from "../../helpers/inventory";
import { cookieTypeInput, versionInput } from "../../helpers/recipes";

const prisma = createTestPrisma();
let admin: { id: string };
let plan: string;
let large: string;

beforeAll(async () => {
  admin = await newAdmin({ name: "Session Reader" });
});
beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, cost_snapshots, baking_sessions, baking_session_items, ingredients, purchase_options, ingredient_purchases, stock_movements, settings CASCADE`;
  const flour = await makeIngredient(admin.id, { name: "Flour", category: "FLOUR_GRAIN" });
  const eggs = await makeIngredient(admin.id, {
    name: "Eggs",
    category: "EGG",
    baseUnit: "PIECE",
    gramsPerUnit: "50",
  });
  // Flour Rs. 0.80/g, eggs Rs. 60; the oven rate falls back to Rs. 150 (no setting row).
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

async function cookieType(
  name: string,
  lines: Parameters<typeof cookieTypeInput>[0],
  standardCookieWeightG = "50",
) {
  return unwrap(
    await createCookieType(cookieTypeInput(lines, { name, standardCookieWeightG }), admin.id),
  ).versionId;
}

function unwrap<T>(result: { ok: true; data: T } | { ok: false; code: string; message: string }) {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.data;
}

async function create(overrides: Partial<CreateDraftFormInput> = {}) {
  const form: CreateDraftFormInput = {
    idempotencyKey: randomUUID(),
    bakedOn: "2026-10-18",
    ovenHours: "1",
    ovenMinutes: "30",
    items: [
      { recipeVersionId: plan, cookieWeightG: "50", cookiesProduced: "12" },
      { recipeVersionId: large, cookieWeightG: "75", cookiesProduced: "12", wasteCount: "2" },
    ],
    ...overrides,
  };
  return unwrap(await createDraft(createDraftSchema.parse(form), admin.id)).sessionId;
}

describe("getSession", () => {
  it("shows each item's estimate with its oven share (G-07) and the session totals", async () => {
    const id = await create({ notes: "Two trays", preheatMinutes: "10" });
    const session = await getSession(id);
    expect(session).toMatchObject({
      id,
      bakedOn: "2026-10-18",
      status: "DRAFT",
      lockVersion: 0,
      ovenMinutes: 90,
      ovenRateSnapshot: "150",
      ovenTemperatureC: null,
      preheatMinutes: 10,
      notes: "Two trays",
      createdByName: "Session Reader",
      cancelledAt: null,
      totals: {
        doughG: "1500",
        cookiesProduced: 24,
        saleableCount: 22,
        ingredientCost: "1220",
        ovenCost: "225",
        totalCost: "1445",
        complete: true,
      },
    });
    // Rs. 1,445 / 24 and / 22, unrounded; the UI rounds for display.
    expect(session?.totals.costPerCookie).toMatch(/^60\.2083333/);
    expect(session?.totals.costPerSaleable).toMatch(/^65\.6818181/);
    expect(
      session?.items.map((i) => [
        i.recipeName,
        i.versionNumber,
        i.cookieWeightG,
        i.saleableCount,
        i.doughG,
        i.ingredientCost,
        i.ovenCost,
        i.totalCost,
        i.costPerCookie,
        i.costPerSaleable,
      ]),
    ).toEqual([
      [
        "Plan Example",
        1,
        "50",
        12,
        "600",
        "500",
        "90",
        "590",
        expect.stringMatching(/^49\.1666/),
        expect.stringMatching(/^49\.1666/),
      ],
      ["Large", 1, "75", 10, "900", "720", "135", "855", "71.25", "85.5"],
    ]);
    // Strings only: it survives the trip to a client component.
    expect(JSON.parse(JSON.stringify(session))).toEqual(session);
  });

  it("costs per cookie produced, waste included (G-11), and has no per-saleable cost at 0", async () => {
    const id = await create({
      items: [
        { recipeVersionId: plan, cookieWeightG: "50", cookiesProduced: "24", wasteCount: "2" },
      ],
    });
    const totals = (await getSession(id))?.totals;
    expect(totals).toMatchObject({ ingredientCost: "1000", ovenCost: "225", totalCost: "1225" });
    expect(totals?.costPerCookie).toMatch(/^51\.041666/);
    expect(totals?.costPerSaleable).toMatch(/^55\.681818/);

    const wasted = await create({
      items: [
        { recipeVersionId: plan, cookieWeightG: "50", cookiesProduced: "12", wasteCount: "12" },
      ],
    });
    const session = await getSession(wasted);
    expect(session?.items[0]?.costPerSaleable).toBeNull();
    expect(session?.totals.costPerSaleable).toBeNull();
  });

  it("shows who cancelled a session, and nothing for an unknown one", async () => {
    const id = await create();
    unwrap(await cancelDraft({ sessionId: id, lockVersion: 0 }, admin.id));
    expect(await getSession(id)).toMatchObject({
      status: "CANCELLED",
      lockVersion: 1,
      cancelledByName: "Session Reader",
      cancelledAt: expect.any(String),
    });
    expect(await getSession(randomUUID())).toBeNull();
  });
});

describe("listSessions", () => {
  it("lists the newest baking day first with types, cookies and the estimate", async () => {
    const older = await create({
      bakedOn: "2026-10-01",
      items: [{ recipeVersionId: plan, cookieWeightG: "50", cookiesProduced: "12" }],
    });
    const newer = await create();
    const rows = await listSessions();
    expect(rows.map((r) => r.id)).toEqual([newer, older]);
    expect(rows[0]).toMatchObject({
      bakedOn: "2026-10-18",
      status: "DRAFT",
      cookieTypes: ["Plan Example v1", "Large v1"],
      cookiesProduced: 24,
      ovenMinutes: 90,
      totalCost: "1445",
      costIsEstimate: true,
      complete: true,
    });
    expect(rows[0]?.costPerCookie).toMatch(/^60\.2083/);
    expect(rows[1]).toMatchObject({ cookieTypes: ["Plan Example v1"], totalCost: "725" });
  });

  it("filters by status and by an inclusive day range", async () => {
    const first = await create({ bakedOn: "2026-10-01" });
    const middle = await create({ bakedOn: "2026-10-10" });
    const last = await create({ bakedOn: "2026-10-18" });
    unwrap(await cancelDraft({ sessionId: middle, lockVersion: 0 }, admin.id));
    const ids = async (filters: Parameters<typeof listSessions>[0]) =>
      (await listSessions(filters)).map((r) => r.id);
    expect(await ids({ status: "CANCELLED" })).toEqual([middle]);
    expect(await ids({ status: "DRAFT" })).toEqual([last, first]);
    expect(await ids({ status: "CONFIRMED" })).toEqual([]);
    expect(await ids({ from: "2026-10-10" })).toEqual([last, middle]);
    expect(await ids({ to: "2026-10-10" })).toEqual([middle, first]);
    expect(await ids({ from: "2026-10-10", to: "2026-10-10" })).toEqual([middle]);
    expect(await ids({ from: "2026-10-11", to: "2026-10-17" })).toEqual([]);
    expect(await ids({ status: "DRAFT", from: "2026-10-02" })).toEqual([last]);
  });
});

describe("getSessionEditorData", () => {
  it("offers every unarchived version with today's costs and stock, and the current rate", async () => {
    const planRecipe = (await prisma.recipeVersion.findUniqueOrThrow({ where: { id: plan } }))
      .recipeId;
    const flour = (await prisma.ingredient.findFirstOrThrow({ where: { name: "Flour" } })).id;
    const v2 = unwrap(
      await saveRecipeVersion(
        versionInput(planRecipe, plan, [{ ingredientId: flour, qty: "600", unit: "g" }]),
        admin.id,
      ),
    ).versionId;
    const data = await getSessionEditorData();
    expect(data.ovenRate).toBe("150.0000");
    expect(
      data.versions.map((v) => [v.recipeName, v.versionNumber, v.isCurrent, v.archived]),
    ).toEqual([
      ["Large", 1, true, false],
      ["Plan Example", 2, true, false],
      ["Plan Example", 1, false, false],
    ]);
    expect(data.versions[2]).toMatchObject({
      id: plan,
      baseDoughG: "600.0000",
      standardCookieWeightG: "50",
      expectedYield: 12,
    });
    expect(data.versions[2]?.lines).toEqual([
      { ingredientId: flour, name: "Flour", baseUnit: "G", qty: "550", unitCost: "0.8" },
      {
        ingredientId: expect.any(String),
        name: "Eggs",
        baseUnit: "PIECE",
        qty: "1",
        unitCost: "60",
      },
    ]);
    expect(data.stock[flour]).toBe("5000");
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
    expect(v2).toBe(data.versions[1]?.id);
  });

  it("hides archived versions and types unless the draft already uses them, and keeps its rate", async () => {
    const largeRecipe = (await prisma.recipeVersion.findUniqueOrThrow({ where: { id: large } }))
      .recipeId;
    unwrap(await setCookieTypeArchived(largeRecipe, true));
    expect((await getSessionEditorData()).versions.map((v) => v.id)).toEqual([plan]);
    const kept = await getSessionEditorData({ ovenRate: "175", keepVersionIds: [large] });
    expect(kept.ovenRate).toBe("175");
    expect(kept.versions.map((v) => [v.id, v.archived])).toEqual([
      [large, true],
      [plan, false],
    ]);
  });

  it("leaves out an archived old version", async () => {
    const planRecipe = (await prisma.recipeVersion.findUniqueOrThrow({ where: { id: plan } }))
      .recipeId;
    const flour = (await prisma.ingredient.findFirstOrThrow({ where: { name: "Flour" } })).id;
    unwrap(
      await saveRecipeVersion(
        versionInput(planRecipe, plan, [{ ingredientId: flour, qty: "600", unit: "g" }]),
        admin.id,
      ),
    );
    unwrap(await setRecipeVersionArchived(plan, true));
    const ids = (await getSessionEditorData()).versions.map((v) => v.id);
    expect(ids).not.toContain(plan);
    expect(ids).toHaveLength(2);
  });
});
