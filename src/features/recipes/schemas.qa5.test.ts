// QA (M5, T5.2): independent boundary probes of the recipe Zod schemas. Expected values are
// derived by hand from ARCH §4.1 (Decimal(14,4) quantities), §4.2 (kg/L ×1000), §4.7 (whole
// pieces) and D-31 (names), not copied from the implementation.
import { describe, expect, it } from "vitest";
import { normalizeName as inventoryNormalizeName } from "@/features/inventory/schemas";
import { baseQtyFromInput as inventoryBaseQty } from "@/features/inventory/schemas";
import { normalizeName } from "@/lib/names";
import { baseQtyFromInput } from "@/lib/units";
import { createCookieTypeSchema, saveRecipeVersionSchema } from "./schemas";

const KEY = "0195f0a0-0000-7000-8000-00000000000a";
const ING = "0195f0a0-0000-7000-8000-00000000000b";
const RECIPE = "0195f0a0-0000-7000-8000-00000000000c";
const VERSION = "0195f0a0-0000-7000-8000-00000000000d";

function ingredientId(n: number) {
  return `0195f0a0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
}

function base(overrides: Record<string, unknown> = {}) {
  return {
    idempotencyKey: KEY,
    name: "Classic",
    standardCookieWeightG: "50",
    expectedYield: "12",
    lines: [{ ingredientId: ING, qty: "300", unit: "g" }],
    ...overrides,
  };
}

function lineQty(qty: string, unit: string) {
  const result = createCookieTypeSchema.safeParse(
    base({ lines: [{ ingredientId: ING, qty, unit }] }),
  );
  return result.success ? result.data.version.lines[0]?.qty : null;
}

function field(overrides: Record<string, unknown>, path: string) {
  const result = createCookieTypeSchema.safeParse(base(overrides));
  if (result.success) return { ok: true as const, data: result.data };
  return {
    ok: false as const,
    paths: result.error.issues.map((issue) => issue.path.join(".")),
    path,
  };
}

describe("line quantities (Decimal(14,4) in the base unit)", () => {
  it.each([
    // [typed, unit, expected base-unit string or null]
    ["0.0001", "g", "0.0001"],
    ["0.00001", "g", null], // 5 dp in grams can't be stored
    ["0.0000001", "kg", "0.0001"], // 7 dp kg = 0.0001 g
    ["0.00000001", "kg", null], // 8 dp kg
    ["0.00005", "kg", "0.0500"],
    ["0.00005", "l", "0.0500"],
    ["1.2345678", "kg", "1234.5678"],
    ["9999999999.9999", "g", "9999999999.9999"],
    ["10000000000", "g", null],
    ["9999999.9999999", "kg", "9999999999.9999"],
    ["10000000", "kg", null],
    ["2", "piece", "2.0000"],
    ["2.0000", "piece", "2.0000"],
    ["1.5", "piece", null],
    ["0.9999", "piece", null],
    ["0", "g", null],
    ["0.0000", "g", null],
    ["-1", "g", null],
    ["-0", "g", null],
    ["1e5", "g", null],
    ["NaN", "g", null],
    ["Infinity", "g", null],
    ["0x10", "g", null],
    ["1,000", "g", null],
    [".5", "g", null],
    ["5.", "g", null],
    ["+5", "g", null],
    ["٣", "g", null], // Arabic-Indic digit three
    [" 250 ", "g", "250.0000"],
  ])("%s %s -> %s", (qty, unit, expected) => {
    expect(lineQty(qty, unit)).toBe(expected);
  });

  it("rejects units outside the allowed list", () => {
    for (const unit of ["G", "kgs", "oz", "", "pieces"]) {
      expect(lineQty("1", unit)).toBeNull();
    }
  });

  it("rejects a number instead of a string (no JS float path)", () => {
    const result = createCookieTypeSchema.safeParse(
      base({ lines: [{ ingredientId: ING, qty: 2, unit: "g" }] }),
    );
    expect(result.success).toBe(false);
  });
});

describe("version fields", () => {
  it.each([
    ["50", "50.0000"],
    ["0.0001", "0.0001"],
    ["10000", "10000.0000"],
    ["10000.0001", null],
    ["0", null],
    ["12.34567", null],
    ["1e2", null],
    ["", null],
  ])("standard cookie weight %s -> %s", (value, expected) => {
    const result = field({ standardCookieWeightG: value }, "standardCookieWeightG");
    expect(result.ok ? result.data.version.standardCookieWeightG : null).toBe(expected);
  });

  it.each([
    ["1", 1],
    ["100000", 100000],
    ["0", null],
    ["100001", null],
    ["1.0", null],
    ["-1", null],
    ["1e3", null],
    ["١٢", null],
    [" 12 ", 12],
  ])("expected yield %s -> %s", (value, expected) => {
    const result = field({ expectedYield: value }, "expectedYield");
    expect(result.ok ? result.data.version.expectedYield : null).toBe(expected);
  });

  it.each([
    [undefined, null],
    ["", null],
    ["   ", null],
    ["690", "690.0000"],
    ["9999999999.9999", "9999999999.9999"],
    ["10000000000", "invalid"],
    ["0", "invalid"],
    ["-5", "invalid"],
    ["1.23456", "invalid"],
  ])("measured dough %s -> %s", (value, expected) => {
    const result = field({ measuredDoughG: value }, "measuredDoughG");
    if (expected === "invalid") {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.paths).toContain("measuredDoughG");
    } else {
      expect(result.ok ? result.data.version.measuredDoughG : "rejected").toBe(expected);
    }
  });

  it("drops a client-sent dough estimate or totals (the server computes them)", () => {
    const result = createCookieTypeSchema.parse(
      base({ estimatedDoughG: "1", recipeCost: "0", versionNumber: 99 }),
    );
    expect(result.version).not.toHaveProperty("estimatedDoughG");
    expect(result.version).not.toHaveProperty("recipeCost");
    expect(result).not.toHaveProperty("versionNumber");
  });

  it("accepts exactly 100 lines and rejects 101", () => {
    const lines = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        ingredientId: ingredientId(i + 1),
        qty: "1",
        unit: "g",
      }));
    expect(createCookieTypeSchema.safeParse(base({ lines: lines(100) })).success).toBe(true);
    const over = createCookieTypeSchema.safeParse(base({ lines: lines(101) }));
    expect(over.success).toBe(false);
  });

  it("keeps sort order as given and flags only the repeated line of a duplicate", () => {
    const result = createCookieTypeSchema.safeParse(
      base({
        lines: [
          { ingredientId: ingredientId(1), qty: "1", unit: "g" },
          { ingredientId: ingredientId(2), qty: "1", unit: "g" },
          { ingredientId: ingredientId(1), qty: "2", unit: "kg" },
        ],
      }),
    );
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path.join("."))).toEqual(["lines.2.ingredientId"]);
    }
  });

  it("enforces text limits on description, notes and line notes", () => {
    expect(field({ description: "d".repeat(1000) }, "description").ok).toBe(true);
    expect(field({ description: "d".repeat(1001) }, "description").ok).toBe(false);
    expect(field({ notes: "n".repeat(1001) }, "notes").ok).toBe(false);
    expect(
      field(
        { lines: [{ ingredientId: ING, qty: "1", unit: "g", note: "x".repeat(201) }] },
        "lines.0.note",
      ).ok,
    ).toBe(false);
  });
});

describe("cookie type names (D-31)", () => {
  function name(value: string) {
    const result = createCookieTypeSchema.safeParse(base({ name: value }));
    return result.success ? result.data.name : null;
  }

  it("NFC-normalises, trims and collapses all whitespace", () => {
    expect(name("Café  Mocha")).toBe("Café Mocha");
    expect(name("\tCoffee\n\nChip ")).toBe("Coffee Chip");
    expect(name("Coffee　Chip")).toBe("Coffee Chip");
  });

  it("allows 100 characters and refuses 101 or only whitespace", () => {
    expect(name("a".repeat(100))).toBe("a".repeat(100));
    expect(name(`  ${"a".repeat(100)}  `)).toBe("a".repeat(100));
    expect(name("a".repeat(101))).toBeNull();
    expect(name(" \t\n ")).toBeNull();
  });

  it("accepts a non-ASCII name that fits the 100-character database CHECK", () => {
    // 50 cookies = 100 UTF-16 units, 50 code points in Postgres.
    expect(name("\u{1F36A}".repeat(50))).toBe("\u{1F36A}".repeat(50));
  });
});

describe("saveRecipeVersionSchema ids", () => {
  it("rejects a non-UUID recipe id, base version id or idempotency key", () => {
    const valid = {
      idempotencyKey: KEY,
      recipeId: RECIPE,
      baseVersionId: VERSION,
      standardCookieWeightG: "50",
      expectedYield: "12",
      lines: [{ ingredientId: ING, qty: "1", unit: "g" }],
    };
    expect(saveRecipeVersionSchema.safeParse(valid).success).toBe(true);
    for (const key of ["recipeId", "baseVersionId", "idempotencyKey"]) {
      for (const bad of ["", "x", "1; DROP TABLE recipes", undefined]) {
        expect(saveRecipeVersionSchema.safeParse({ ...valid, [key]: bad }).success).toBe(false);
      }
    }
  });
});

describe("helpers moved to lib (inventory behaviour unchanged)", () => {
  it("inventory re-exports the very same functions", () => {
    expect(inventoryNormalizeName).toBe(normalizeName);
    expect(inventoryBaseQty).toBe(baseQtyFromInput);
  });

  it("baseQtyFromInput keeps its contract", () => {
    expect(baseQtyFromInput("1.5", "kg")).toBe("1500.0000");
    expect(baseQtyFromInput("2", "l")).toBe("2000.0000");
    expect(baseQtyFromInput("1.5", "piece")).toBeNull();
    expect(baseQtyFromInput("0", "g")).toBeNull();
    expect(baseQtyFromInput("0.00001", "g")).toBeNull();
  });
});
