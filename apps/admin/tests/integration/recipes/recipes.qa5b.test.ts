// Independent QA for M5 T5.3–T5.8 (qa5b): live preview vs server agreement, rounding, action
// error shapes, archive/restore rules and the editor's round trip of a saved version.
// Expected numbers are computed by hand from ARCH §4.6/§4.7, not copied from the implementation.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { listRecipeFormIngredients } from "@/features/inventory/queries";
import { setIngredientArchived } from "@/features/inventory/service";
import * as actions from "@/features/recipes/actions";
import { liveEstimate, type EditorIngredient } from "@/features/recipes/components/RecipeCostPanel";
import { getCookieType, getRecipeVersion, listCookieTypes } from "@/features/recipes/queries";
import { createCookieType, saveRecipeVersion } from "@/features/recipes/service";
import { formatLKR } from "@haru/domain/money";
import { INPUT_UNITS, formatQty, type InputUnit } from "@/lib/units";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin, signIn, useCookie } from "../../helpers/auth";
import { buy, makeIngredient, makeOption } from "../../helpers/inventory";
import { cookieTypeInput, versionInput } from "../../helpers/recipes";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prisma = createTestPrisma();
let admin: { id: string; email: string };

beforeAll(async () => {
  admin = await newAdmin({ name: "QA5b" });
});
beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, ingredients, purchase_options, ingredient_purchases, stock_movements CASCADE`;
  useCookie(null);
});
afterAll(async () => {
  await prisma.$disconnect();
});

function unwrap<T>(result: { ok: true; data: T } | { ok: false; code: string; message: string }) {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.data;
}

type FormLine = { ingredientId: string; qty: string; unit: InputUnit };

/** What the editor's live panel shows for these form lines, with the page's ingredient list. */
async function livePanel(lines: FormLine[], measuredDoughG = "", standardCookieWeightG = "50") {
  const ingredients: EditorIngredient[] = await listRecipeFormIngredients();
  const live = liveEstimate({
    lines,
    byId: new Map(ingredients.map((i) => [i.id, i])),
    measuredDoughG,
    standardCookieWeightG,
  });
  return {
    estimatedDough: formatQty(live.estimatedDoughG, "G"),
    baseDough: formatQty(live.baseDoughG, "G"),
    usesMeasured: live.usesMeasuredDough,
    recipeCost: formatLKR(live.recipeCost),
    perCookie: live.perCookie ? formatLKR(live.perCookie) : null,
    complete: live.complete,
    source: live.source,
  };
}

/** What the saved version's pages show (server, getRecipeVersion). */
async function serverView(versionId: string) {
  const view = await getRecipeVersion(versionId);
  if (!view) throw new Error("version missing");
  return {
    estimatedDough: formatQty(view.estimatedDoughG, "G"),
    baseDough: formatQty(view.baseDoughG, "G"),
    usesMeasured: view.usesMeasuredDough,
    recipeCost: formatLKR(view.cost.recipeCost),
    perCookie: formatLKR(view.cost.costPerCookie),
    complete: view.cost.complete,
    source: view.cost.source,
  };
}

describe("live preview vs server (T5.7 vs T5.4)", () => {
  it("agree on G-10 with a mix of WAC and pack prices, typed in kg and L", async () => {
    const flour = await makeIngredient(admin.id, { name: "Flour" });
    const butter = await makeIngredient(admin.id, { name: "Butter" });
    const milk = await makeIngredient(admin.id, {
      name: "Milk",
      baseUnit: "ML",
      gramsPerUnit: "1.03",
    });
    const eggs = await makeIngredient(admin.id, {
      name: "Eggs",
      baseUnit: "PIECE",
      gramsPerUnit: "50",
    });
    // Flour WAC 0.30/g; butter pack 500 g @ 900 → 1.80/g; milk 1 L @ 400 → 0.40/ml; eggs 60.
    await buy(admin.id, { ingredientId: flour, newPackSize: "1000", pricePerPack: "300" });
    await makeOption(admin.id, butter, { packSize: "500", latestPrice: "900" });
    await makeOption(admin.id, milk, { packSize: "1000", packUnit: "ml", latestPrice: "400" });
    await buy(admin.id, {
      ingredientId: eggs,
      newPackSize: "10",
      newPackUnit: "piece",
      pricePerPack: "600",
    });
    const lines: FormLine[] = [
      { ingredientId: flour, qty: "0.3", unit: "kg" },
      { ingredientId: butter, qty: "200", unit: "g" },
      { ingredientId: milk, qty: "0.05", unit: "l" },
      { ingredientId: eggs, qty: "2", unit: "piece" },
    ];
    const saved = unwrap(await createCookieType(cookieTypeInput(lines), admin.id));
    // Hand: dough 300 + 200 + 50 × 1.03 + 2 × 50 = 651.5 g; cost 90 + 360 + 20 + 120 = 590;
    // per 50 g cookie 590 × 50 / 651.5 = 45.2801… → Rs. 45.28.
    const expected = {
      estimatedDough: "651.5 g",
      baseDough: "651.5 g",
      usesMeasured: false,
      recipeCost: "Rs. 590.00",
      perCookie: "Rs. 45.28",
      complete: true,
      source: "LATEST_PRICE",
    };
    expect(await serverView(saved.versionId)).toEqual(expected);
    expect(await livePanel(lines)).toEqual(expected);
  });

  it("agree with a measured dough weight and an unpriced line", async () => {
    const flour = await makeIngredient(admin.id, { name: "Flour" });
    const sugar = await makeIngredient(admin.id, { name: "Sugar" });
    await makeOption(admin.id, flour, { packSize: "1000", latestPrice: "300" });
    const lines: FormLine[] = [
      { ingredientId: flour, qty: "300", unit: "g" },
      { ingredientId: sugar, qty: "100", unit: "g" },
    ];
    const saved = unwrap(
      await createCookieType(cookieTypeInput(lines, { measuredDoughG: "380" }), admin.id),
    );
    // Hand: 90 × 50 / 380 = 11.8421… → Rs. 11.84, incomplete, source NONE.
    const expected = {
      estimatedDough: "400.0 g",
      baseDough: "380.0 g",
      usesMeasured: true,
      recipeCost: "Rs. 90.00",
      perCookie: "Rs. 11.84",
      complete: false,
      source: "NONE",
    };
    expect(await serverView(saved.versionId)).toEqual(expected);
    expect(await livePanel(lines, "380")).toEqual(expected);
  });

  it("DEFECT: live panel rounds a pack-price unit cost to 8 dp before multiplying", async () => {
    // Pack 3000 g @ Rs. 1,000 → Rs. 1/3 per g exactly. 301.515 g → 100.505 → Rs. 100.51.
    const butter = await makeIngredient(admin.id, { name: "Butter" });
    await makeOption(admin.id, butter, { packSize: "3000", latestPrice: "1000" });
    const lines: FormLine[] = [{ ingredientId: butter, qty: "301.515", unit: "g" }];
    const saved = unwrap(await createCookieType(cookieTypeInput(lines), admin.id));
    expect((await serverView(saved.versionId)).recipeCost).toBe("Rs. 100.51");
    // The client gets unitCost "0.33333333", so 301.515 × 0.33333333 = 100.50499… → Rs. 100.50.
    expect((await livePanel(lines)).recipeCost).toBe("Rs. 100.51");
  });

  it("DEFECT: server rounds costs to 4 dp before the 2 dp display (double rounding)", async () => {
    // Pack 1000 g @ Rs. 411.66 → 0.41166 per g exactly. 3 g → 1.23498 → Rs. 1.23 (round once).
    const salt = await makeIngredient(admin.id, { name: "Salt" });
    await makeOption(admin.id, salt, { packSize: "1000", latestPrice: "411.66" });
    const lines: FormLine[] = [{ ingredientId: salt, qty: "3", unit: "g" }];
    const saved = unwrap(await createCookieType(cookieTypeInput(lines), admin.id));
    expect((await livePanel(lines)).recipeCost).toBe("Rs. 1.23");
    // getRecipeVersion returns "1.2350" (rounded to 4 dp), which formatLKR shows as Rs. 1.24.
    expect((await serverView(saved.versionId)).recipeCost).toBe("Rs. 1.23");
    const view = await getRecipeVersion(saved.versionId);
    expect(formatLKR(view?.lines[0]?.lineCost ?? "0")).toBe("Rs. 1.23");
  });
});

describe("recipe actions: error shapes (T5.4, D-39)", () => {
  async function ingredients() {
    const flour = await makeIngredient(admin.id, { name: "Flour" });
    const eggs = await makeIngredient(admin.id, {
      name: "Eggs",
      baseUnit: "PIECE",
      gramsPerUnit: "50",
    });
    return { flour, eggs };
  }

  it("keys several line errors by their full path in one response", async () => {
    const { flour, eggs } = await ingredients();
    useCookie(await signIn(admin.email));
    const result = await actions.createCookieType({
      idempotencyKey: randomUUID(),
      name: "Bad lines",
      standardCookieWeightG: "50",
      expectedYield: "12",
      lines: [
        { ingredientId: flour, qty: "100", unit: "g", note: "x".repeat(201) },
        { ingredientId: eggs, qty: "1e2", unit: "piece" },
        { ingredientId: flour, qty: "NaN", unit: "g" },
        { ingredientId: "not-a-uuid", qty: "-1", unit: "g" },
      ],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("VALIDATION");
    expect(Object.keys(result.fieldErrors ?? {}).sort()).toEqual(
      [
        "lines.0.note",
        "lines.1.qty",
        "lines.2.ingredientId",
        "lines.2.qty",
        "lines.3.ingredientId",
        "lines.3.qty",
      ].sort(),
    );
    expect(await prisma.recipe.count()).toBe(0);
  });

  it("returns service line errors (wrong unit, archived ingredient) keyed by line", async () => {
    const { flour, eggs } = await ingredients();
    unwrap(await setIngredientArchived(flour, true));
    useCookie(await signIn(admin.email));
    const result = await actions.createCookieType({
      idempotencyKey: randomUUID(),
      name: "Service errors",
      standardCookieWeightG: "50",
      expectedYield: "12",
      lines: [
        { ingredientId: flour, qty: "100", unit: "g" },
        { ingredientId: eggs, qty: "2", unit: "g" },
      ],
    });
    expect(result).toMatchObject({ ok: false, code: "INVALID_LINES" });
    if (result.ok) return;
    expect(Object.keys(result.fieldErrors ?? {}).sort()).toEqual([
      "lines.0.ingredientId",
      "lines.1.unit",
    ]);
    expect(await prisma.recipeVersion.count()).toBe(0);
  });

  it("refuses malformed ids and non-boolean archive flags as validation errors", async () => {
    useCookie(await signIn(admin.email));
    expect(await actions.archiveCookieType({ recipeId: "x", archived: true })).toMatchObject({
      ok: false,
      code: "VALIDATION",
      fieldErrors: { recipeId: expect.any(Array) },
    });
    expect(
      await actions.archiveRecipeVersion({ versionId: randomUUID(), archived: "true" }),
    ).toMatchObject({
      ok: false,
      code: "VALIDATION",
      fieldErrors: { archived: expect.any(Array) },
    });
    expect(await actions.updateCookieType({ recipeId: "1; DROP", name: "x" })).toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
    expect(await actions.createCookieType(null)).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await actions.saveRecipeVersion("nope")).toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
  });

  it("reports unknown ids as NOT_FOUND for every action", async () => {
    const { flour } = await ingredients();
    useCookie(await signIn(admin.email));
    const unknown = randomUUID();
    const results = [
      await actions.updateCookieType({ recipeId: unknown, name: "Ghost" }),
      await actions.archiveCookieType({ recipeId: unknown, archived: true }),
      await actions.archiveRecipeVersion({ versionId: unknown, archived: true }),
      await actions.saveRecipeVersion({
        idempotencyKey: randomUUID(),
        recipeId: unknown,
        baseVersionId: randomUUID(),
        standardCookieWeightG: "50",
        expectedYield: "12",
        lines: [{ ingredientId: flour, qty: "100", unit: "g" }],
      }),
    ];
    expect(results.map((r) => (r.ok ? "ok" : r.code))).toEqual([
      "NOT_FOUND",
      "NOT_FOUND",
      "NOT_FOUND",
      "NOT_FOUND",
    ]);
  });

  it("a stale editor gets STALE_VERSION without field errors; a resubmit of the winner replays", async () => {
    const { flour } = await ingredients();
    const v1 = unwrap(
      await createCookieType(
        cookieTypeInput([{ ingredientId: flour, qty: "100", unit: "g" }]),
        admin.id,
      ),
    );
    useCookie(await signIn(admin.email));
    const form = (key: string, qty: string) => ({
      idempotencyKey: key,
      recipeId: v1.recipeId,
      baseVersionId: v1.versionId,
      standardCookieWeightG: "50",
      expectedYield: "12",
      lines: [{ ingredientId: flour, qty, unit: "g" }],
    });
    const winnerKey = randomUUID();
    const winner = unwrap(await actions.saveRecipeVersion(form(winnerKey, "110")));
    const stale = await actions.saveRecipeVersion(form(randomUUID(), "120"));
    expect(stale).toMatchObject({ ok: false, code: "STALE_VERSION" });
    if (!stale.ok) expect(stale.fieldErrors).toBeUndefined();
    // A double submit of the winning form (same key) returns the same version, not v3.
    expect(await actions.saveRecipeVersion(form(winnerKey, "110"))).toEqual({
      ok: true,
      data: winner,
    });
    expect(await prisma.recipeVersion.count({ where: { recipeId: v1.recipeId } })).toBe(2);
  });
});

describe("archive and restore (T5.3)", () => {
  async function typeWithTwoVersions() {
    const flour = await makeIngredient(admin.id, { name: "Flour" });
    const lines = [{ ingredientId: flour, qty: "100", unit: "g" as const }];
    const v1 = unwrap(await createCookieType(cookieTypeInput(lines), admin.id));
    const v2 = unwrap(
      await saveRecipeVersion(versionInput(v1.recipeId, v1.versionId, lines), admin.id),
    );
    return { flour, lines, v1, v2 };
  }

  it("restoring an archived cookie type allows new versions again, from the same base", async () => {
    const { lines, v1, v2 } = await typeWithTwoVersions();
    useCookie(await signIn(admin.email));
    unwrap(await actions.archiveCookieType({ recipeId: v1.recipeId, archived: true }));
    const refused = await actions.saveRecipeVersion({
      idempotencyKey: randomUUID(),
      recipeId: v1.recipeId,
      baseVersionId: v2.versionId,
      standardCookieWeightG: "50",
      expectedYield: "12",
      lines,
    });
    expect(refused).toMatchObject({ ok: false, code: "ARCHIVED" });
    unwrap(await actions.archiveCookieType({ recipeId: v1.recipeId, archived: false }));
    const v3 = unwrap(
      await actions.saveRecipeVersion({
        idempotencyKey: randomUUID(),
        recipeId: v1.recipeId,
        baseVersionId: v2.versionId,
        standardCookieWeightG: "50",
        expectedYield: "12",
        lines,
      }),
    );
    expect(v3.versionNumber).toBe(3);
    expect(await listCookieTypes()).toHaveLength(1);
  });

  it("an archived version is restorable, still readable and never current; the current one stays refusable", async () => {
    const { v1, v2 } = await typeWithTwoVersions();
    useCookie(await signIn(admin.email));
    unwrap(await actions.archiveRecipeVersion({ versionId: v1.versionId, archived: true }));
    expect(await getRecipeVersion(v1.versionId)).toMatchObject({
      archived: true,
      isCurrent: false,
    });
    unwrap(await actions.archiveRecipeVersion({ versionId: v1.versionId, archived: false }));
    expect(await getRecipeVersion(v1.versionId)).toMatchObject({ archived: false });
    expect(
      await actions.archiveRecipeVersion({ versionId: v2.versionId, archived: true }),
    ).toMatchObject({ ok: false, code: "CURRENT_VERSION" });
    // Restoring the current version (never archived) is a harmless no-op.
    expect(
      await actions.archiveRecipeVersion({ versionId: v2.versionId, archived: false }),
    ).toMatchObject({ ok: true });
    expect((await getCookieType(v1.recipeId))?.versions.map((v) => v.archived)).toEqual([
      false,
      false,
    ]);
  });
});

describe("editor round trip (versions/new page → saveRecipeVersion)", () => {
  /** Every column of a version and its lines, as Postgres text, for a byte-for-byte compare. */
  async function snapshot(versionId: string) {
    const rows = await prisma.$queryRaw<{ v: string; l: string | null }[]>`
      SELECT row_to_json(v)::text AS v,
             (SELECT json_agg(row_to_json(l) ORDER BY l.sort_order)::text
                FROM recipe_ingredients l WHERE l.recipe_version_id = v.id) AS l
        FROM recipe_versions v WHERE v.id = ${versionId}`;
    return rows[0];
  }

  it("re-saving the page's defaults creates v2 with the same content, and v1 is byte-for-byte unchanged", async () => {
    const flour = await makeIngredient(admin.id, { name: "Flour" });
    const milk = await makeIngredient(admin.id, {
      name: "Milk",
      baseUnit: "ML",
      gramsPerUnit: "1.0333",
    });
    const eggs = await makeIngredient(admin.id, {
      name: "Eggs",
      baseUnit: "PIECE",
      gramsPerUnit: "50",
    });
    const v1 = unwrap(
      await createCookieType(
        cookieTypeInput(
          [
            { ingredientId: flour, qty: "0.0001", unit: "kg" },
            { ingredientId: milk, qty: "1.2345678", unit: "l" },
            { ingredientId: eggs, qty: "3", unit: "piece", note: "room temperature" },
          ],
          { measuredDoughG: "1500.5", notes: "Chill 1 h", standardCookieWeightG: "45.5" },
        ),
        admin.id,
      ),
    );
    const before = await snapshot(v1.versionId);

    // What /recipes/[id]/versions/new puts into the form (base-unit strings, first input unit).
    const view = await getRecipeVersion(v1.versionId);
    if (!view) throw new Error("missing");
    const v2 = unwrap(
      await saveRecipeVersion(
        versionInput(
          v1.recipeId,
          v1.versionId,
          view.lines.map((line) => ({
            ingredientId: line.ingredientId,
            qty: line.qty,
            unit: INPUT_UNITS[line.baseUnit][0],
            note: line.note ?? "",
          })),
          {
            standardCookieWeightG: view.standardCookieWeightG,
            expectedYield: String(view.expectedYield),
            measuredDoughG: view.measuredDoughG ?? "",
            notes: view.notes ?? "",
          },
        ),
        admin.id,
      ),
    );
    expect(v2.versionNumber).toBe(2);
    const after = await getRecipeVersion(v2.versionId);
    // Hand: 0.1 g flour + 1234.5678 ml × 1.0333 (= 1275.67890774) + 3 eggs × 50 g
    // = 1425.77890774 → 1425.7789 g.
    expect(after).toMatchObject({
      estimatedDoughG: view.estimatedDoughG,
      measuredDoughG: "1500.5",
      standardCookieWeightG: "45.5",
      notes: "Chill 1 h",
    });
    expect(view.estimatedDoughG).toBe("1425.7789");
    expect(after?.lines.map((l) => [l.qty, l.note])).toEqual([
      ["0.1", null],
      ["1234.5678", null],
      ["3", "room temperature"],
    ]);
    expect(await snapshot(v1.versionId)).toEqual(before);
  });
});
