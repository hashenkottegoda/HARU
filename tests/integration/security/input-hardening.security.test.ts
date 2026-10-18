// Security review (checkpoint C2): input that passes Zod but that the database can't store must be
// refused by validation, so an action answers with an ActionResult instead of an unhandled 500.
//
// 1. NUL (U+0000): Postgres text can't hold it ("invalid byte sequence for encoding UTF8: 0x00").
//    Baking notes and the reversal reason already refuse it (D-45); every other free-text field
//    must too.
// 2. lockVersion: the column is a 32-bit int, but the schema only says "a non-negative integer",
//    so a value above 2^31 - 1 reaches Prisma and throws instead of answering STALE.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import * as bakingActions from "@/features/baking/actions";
import { createDraftSchema, reverseSessionSchema } from "@/features/baking/schemas";
import { createDraft } from "@/features/baking/service";
import { saveCalculationSchema } from "@/features/calculator/schemas";
import * as inventoryActions from "@/features/inventory/actions";
import { listIngredients } from "@/features/inventory/queries";
import {
  addPurchaseOptionSchema,
  ingredientFiltersSchema,
  ingredientSchema,
  recordPurchaseSchema,
  reversePurchaseSchema,
  stockChangeSchema,
  updateIngredientSchema,
  updatePurchaseOptionSchema,
} from "@/features/inventory/schemas";
import {
  createCookieTypeSchema,
  saveRecipeVersionSchema,
  updateCookieTypeSchema,
} from "@/features/recipes/schemas";
import { createCookieType } from "@/features/recipes/service";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin, signIn, useCookie } from "../../helpers/auth";
import { makeIngredient } from "../../helpers/inventory";
import { cookieTypeInput } from "../../helpers/recipes";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), refresh: vi.fn() }));

const NUL = "a\u0000b";
const id = () => randomUUID();

type Case = {
  field: string;
  schema: z.ZodType;
  valid: Record<string, unknown>;
  set: (input: Record<string, unknown>, value: string) => Record<string, unknown>;
};

const top =
  (key: string) =>
  (input: Record<string, unknown>, value: string): Record<string, unknown> => ({
    ...input,
    [key]: value,
  });

const ingredient = { name: "Flour", category: "OTHER", baseUnit: "G" };
const option = { ingredientId: id(), packSize: "1000", packUnit: "g", label: "Bag" };
const purchase = {
  idempotencyKey: id(),
  ingredientId: id(),
  purchaseOptionId: "new",
  newPackSize: "1000",
  newPackUnit: "g",
  newPackLabel: "Bag",
  packs: "1",
  pricePerPack: "100",
  purchasedOn: "2026-10-01",
};
const line = { ingredientId: id(), qty: "100", unit: "g" };
const cookieType = {
  idempotencyKey: id(),
  name: "Choc chip",
  standardCookieWeightG: "50",
  expectedYield: "12",
  lines: [line],
};
const version = {
  idempotencyKey: id(),
  recipeId: id(),
  baseVersionId: id(),
  standardCookieWeightG: "50",
  expectedYield: "12",
  lines: [line],
};
const draft = {
  idempotencyKey: id(),
  bakedOn: "2026-10-18",
  ovenHours: "1",
  ovenMinutes: "0",
  items: [{ recipeVersionId: id(), cookieWeightG: "50", cookiesProduced: "12" }],
};
const withLineNote = (input: Record<string, unknown>, value: string) => ({
  ...input,
  lines: [{ ...line, note: value }],
});

const cases: Case[] = [
  { field: "ingredient name", schema: ingredientSchema, valid: ingredient, set: top("name") },
  {
    field: "ingredient supplier",
    schema: ingredientSchema,
    valid: ingredient,
    set: top("supplier"),
  },
  { field: "ingredient notes", schema: ingredientSchema, valid: ingredient, set: top("notes") },
  {
    field: "ingredient name (update)",
    schema: updateIngredientSchema,
    valid: { ...ingredient, ingredientId: id() },
    set: top("name"),
  },
  {
    field: "pack size label",
    schema: addPurchaseOptionSchema,
    valid: option,
    set: top("label"),
  },
  {
    field: "pack size label (update)",
    schema: updatePurchaseOptionSchema,
    valid: { ...option, optionId: id() },
    set: top("label"),
  },
  {
    field: "purchase new pack label",
    schema: recordPurchaseSchema,
    valid: purchase,
    set: top("newPackLabel"),
  },
  {
    field: "purchase supplier",
    schema: recordPurchaseSchema,
    valid: purchase,
    set: top("supplier"),
  },
  { field: "purchase notes", schema: recordPurchaseSchema, valid: purchase, set: top("notes") },
  {
    field: "purchase reversal reason",
    schema: reversePurchaseSchema,
    valid: { purchaseId: id(), reason: "Wrong pack" },
    set: top("reason"),
  },
  {
    field: "stock change reason",
    schema: stockChangeSchema,
    valid: {
      idempotencyKey: id(),
      ingredientId: id(),
      kind: "WASTE",
      qty: "10",
      unit: "g",
      reason: "Spilled",
    },
    set: top("reason"),
  },
  {
    field: "cookie type name",
    schema: createCookieTypeSchema,
    valid: cookieType,
    set: top("name"),
  },
  {
    field: "cookie type description",
    schema: createCookieTypeSchema,
    valid: cookieType,
    set: top("description"),
  },
  {
    field: "cookie type name (update)",
    schema: updateCookieTypeSchema,
    valid: { recipeId: id(), name: "Choc chip" },
    set: top("name"),
  },
  {
    field: "recipe line note",
    schema: createCookieTypeSchema,
    valid: cookieType,
    set: withLineNote,
  },
  {
    field: "recipe version notes",
    schema: saveRecipeVersionSchema,
    valid: version,
    set: top("notes"),
  },
  {
    field: "saved calculation name",
    schema: saveCalculationSchema,
    valid: {
      idempotencyKey: id(),
      recipeVersionId: id(),
      cookies: "12",
      cookieWeightG: "50",
    },
    set: top("name"),
  },
  // Already refused (D-45): kept here so they stay refused.
  { field: "baking notes", schema: createDraftSchema, valid: draft, set: top("notes") },
  {
    field: "baking reversal reason",
    schema: reverseSessionSchema,
    valid: { sessionId: id(), reason: "Wrong weight" },
    set: top("reason"),
  },
];

describe("free-text fields refuse a NUL character in validation", () => {
  it.each(cases)("$field", ({ schema, valid, set }) => {
    // The base input is valid, so a failure below can only be the NUL.
    expect(schema.safeParse(valid).success).toBe(true);
    expect(schema.safeParse(set(valid, "ok")).success).toBe(true);
    expect(schema.safeParse(set(valid, NUL)).success).toBe(false);
  });
});

describe("through the actions (signed in)", () => {
  const prisma = createTestPrisma();
  let admin: { id: string; email: string };
  let cookie: string;

  beforeAll(async () => {
    admin = await newAdmin({ name: "Security C2" });
    cookie = await signIn(admin.email);
  });
  beforeEach(async () => {
    useCookie(cookie);
    await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, cost_snapshots, baking_sessions, baking_session_items, baking_consumption, ingredients, purchase_options, ingredient_purchases, stock_movements, settings CASCADE`;
  });
  afterAll(async () => {
    useCookie(null);
    await prisma.$disconnect();
  });

  it("a NUL in an ingredient name is a validation failure, not a database error", async () => {
    const result = await inventoryActions
      .createIngredient({ name: NUL, category: "OTHER", baseUnit: "G" })
      .catch((error: unknown) => ({ thrown: String(error).slice(-240) }));
    expect(result).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await prisma.ingredient.count()).toBe(0);
  });

  it("a NUL in the inventory search (/inventory?q=%00) lists nothing instead of crashing the page", async () => {
    // The page does exactly this with its searchParams.
    const filters = ingredientFiltersSchema.parse({ q: NUL });
    const result = await listIngredients(filters).catch((error: unknown) => ({
      thrown: String(error).slice(-240),
    }));
    expect(result).toEqual([]);
  });

  it.each([
    ["updateBakingDraft", 2 ** 31],
    ["cancelBakingDraft", 2 ** 31],
    ["confirmBakingSession", 2 ** 31],
  ] as const)("%s with lockVersion %d answers with a result, not a throw", async (name, lock) => {
    const flour = await makeIngredient(admin.id, { name: "Flour" });
    const created = await createCookieType(
      cookieTypeInput([{ ingredientId: flour, qty: "600", unit: "g" }]),
      admin.id,
    );
    if (!created.ok) throw new Error(created.code);
    const saved = await createDraft(
      createDraftSchema.parse({
        ...draft,
        idempotencyKey: id(),
        items: [
          { recipeVersionId: created.data.versionId, cookieWeightG: "50", cookiesProduced: "12" },
        ],
      }),
      admin.id,
    );
    if (!saved.ok) throw new Error(saved.code);
    const sessionId = saved.data.sessionId;
    const input =
      name === "updateBakingDraft"
        ? {
            ...draft,
            sessionId,
            lockVersion: lock,
            items: [
              {
                recipeVersionId: created.data.versionId,
                cookieWeightG: "50",
                cookiesProduced: "12",
              },
            ],
          }
        : { sessionId, lockVersion: lock };
    const result = await (bakingActions[name] as (input: unknown) => Promise<unknown>)(input).catch(
      (error: unknown) => ({ thrown: String(error).slice(-240) }),
    );
    expect(result).toMatchObject({ ok: false });
    // Nothing changed either way.
    const session = await prisma.bakingSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect({ status: session.status, lockVersion: session.lockVersion }).toEqual({
      status: "DRAFT",
      lockVersion: 0,
    });
  });
});
