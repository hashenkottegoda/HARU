import { describe, expect, it } from "vitest";
import {
  archiveCookieTypeSchema,
  archiveRecipeVersionSchema,
  createCookieTypeSchema,
  saveRecipeVersionSchema,
  updateCookieTypeSchema,
} from "./schemas";

const KEY = "0195f0a0-0000-7000-8000-000000000001";
const FLOUR = "0195f0a0-0000-7000-8000-000000000002";
const EGGS = "0195f0a0-0000-7000-8000-000000000003";
const RECIPE = "0195f0a0-0000-7000-8000-000000000004";
const VERSION = "0195f0a0-0000-7000-8000-000000000005";

const valid = {
  idempotencyKey: KEY,
  name: "  Classic   Chocolate Chip ",
  standardCookieWeightG: "50",
  expectedYield: "12",
  lines: [
    { ingredientId: FLOUR, qty: "0.3", unit: "kg" },
    { ingredientId: EGGS, qty: "2", unit: "piece", note: " room temperature " },
  ],
};

function issues(input: unknown) {
  const result = createCookieTypeSchema.safeParse(input);
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map((i) => [i.path.join("."), i.message]));
}

describe("createCookieTypeSchema", () => {
  it("normalises the name and converts line quantities to the base unit at 4 dp", () => {
    expect(createCookieTypeSchema.parse(valid)).toEqual({
      idempotencyKey: KEY,
      name: "Classic Chocolate Chip",
      description: null,
      version: {
        lines: [
          { ingredientId: FLOUR, qty: "300.0000", unit: "kg", note: null },
          { ingredientId: EGGS, qty: "2.0000", unit: "piece", note: "room temperature" },
        ],
        standardCookieWeightG: "50.0000",
        expectedYield: 12,
        measuredDoughG: null,
        notes: null,
      },
    });
  });

  it("keeps an optional measured dough weight at 4 dp", () => {
    const parsed = createCookieTypeSchema.parse({ ...valid, measuredDoughG: "640.25" });
    expect(parsed.version.measuredDoughG).toBe("640.2500");
  });

  it.each([
    ["1.5", "Enter a whole number of pieces above 0"],
    ["0", "Enter a whole number of pieces above 0"],
    ["", "Enter a quantity"],
  ])("rejects piece quantity %j", (qty, message) => {
    const lines = [valid.lines[0], { ingredientId: EGGS, qty, unit: "piece" }];
    expect(issues({ ...valid, lines })).toEqual({ "lines.1.qty": message });
  });

  it("rejects bad gram quantities, with the decimal limit of the unit typed", () => {
    expect(
      issues({ ...valid, lines: [{ ingredientId: FLOUR, qty: "1.00001", unit: "g" }] }),
    ).toEqual({
      "lines.0.qty": "Enter an amount above 0 (at most 4 decimal places)",
    });
    expect(issues({ ...valid, lines: [{ ingredientId: FLOUR, qty: "1e3", unit: "kg" }] })).toEqual({
      "lines.0.qty": "Enter an amount above 0 (at most 7 decimal places)",
    });
  });

  it("rejects an empty recipe and the same ingredient twice", () => {
    expect(issues({ ...valid, lines: [] })).toEqual({ lines: "Add at least one ingredient" });
    const twice = [valid.lines[0], { ingredientId: FLOUR, qty: "10", unit: "g" }];
    expect(issues({ ...valid, lines: twice })).toEqual({
      "lines.1.ingredientId": "This ingredient is already in the recipe",
    });
  });

  it.each([
    ["standardCookieWeightG", "0"],
    ["standardCookieWeightG", "10000.0001"],
    ["standardCookieWeightG", "-5"],
    ["expectedYield", "0"],
    ["expectedYield", "2.5"],
    ["expectedYield", "100001"],
    ["measuredDoughG", "0"],
    ["measuredDoughG", "12.34567"],
  ])("rejects %s = %j", (field, value) => {
    expect(Object.keys(issues({ ...valid, [field]: value }))).toEqual([field]);
  });

  it("rejects blank and over-long names, and a missing form key", () => {
    expect(issues({ ...valid, name: "   " })).toEqual({ name: "Enter a name" });
    expect(Object.keys(issues({ ...valid, name: "x".repeat(101) }))).toEqual(["name"]);
    expect(Object.keys(issues({ ...valid, idempotencyKey: "nope" }))).toEqual(["idempotencyKey"]);
  });
});

describe("saveRecipeVersionSchema", () => {
  it("carries the recipe and the version the form was opened on", () => {
    const { idempotencyKey, lines, standardCookieWeightG, expectedYield } = valid;
    const parsed = saveRecipeVersionSchema.parse({
      idempotencyKey,
      recipeId: RECIPE,
      baseVersionId: VERSION,
      lines,
      standardCookieWeightG,
      expectedYield,
      notes: "Less sugar",
    });
    expect(parsed.recipeId).toBe(RECIPE);
    expect(parsed.baseVersionId).toBe(VERSION);
    expect(parsed.version.notes).toBe("Less sugar");
    expect(parsed.version.lines).toHaveLength(2);
  });

  it("requires a valid base version id", () => {
    const result = saveRecipeVersionSchema.safeParse({ ...valid, recipeId: RECIPE });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path.join("."))).toEqual(["baseVersionId"]);
  });
});

describe("updateCookieTypeSchema", () => {
  it("normalises the name and empties a blank description", () => {
    expect(
      updateCookieTypeSchema.parse({ recipeId: RECIPE, name: " Oat  Raisin ", description: "  " }),
    ).toEqual({ recipeId: RECIPE, name: "Oat Raisin", description: null });
  });

  it("rejects a blank name and a bad id", () => {
    const result = updateCookieTypeSchema.safeParse({ recipeId: "nope", name: " " });
    expect(result.error?.issues.map((i) => [i.path.join("."), i.message])).toEqual([
      ["recipeId", "Unknown cookie type"],
      ["name", "Enter a name"],
    ]);
  });
});

describe("archive schemas", () => {
  it("need an id and a boolean", () => {
    expect(archiveCookieTypeSchema.parse({ recipeId: RECIPE, archived: true })).toEqual({
      recipeId: RECIPE,
      archived: true,
    });
    expect(
      archiveRecipeVersionSchema.safeParse({ versionId: VERSION, archived: "yes" }).success,
    ).toBe(false);
    expect(
      archiveRecipeVersionSchema.safeParse({ versionId: "nope", archived: false }).error?.issues[0]
        ?.message,
    ).toBe("Unknown recipe version");
  });
});
