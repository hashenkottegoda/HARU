import { describe, expect, it } from "vitest";
import {
  addPurchaseOptionSchema,
  baseQtyFromInput,
  costPerLabel,
  ingredientFiltersSchema,
  ingredientSchema,
  movementFiltersSchema,
  nameKey,
  normalizeName,
  recordPurchaseSchema,
  reversePurchaseSchema,
  stockChangeSchema,
  toInputMoney,
  updateIngredientSchema,
} from "./schemas";

const ID = "0199f2a4-6c1e-7b3d-9f00-1234567890ab";
const KEY = "0199f2a4-6c1e-7b3d-9f00-abcdefabcdef";

function errors(result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) {
  return Object.fromEntries((result.error?.issues ?? []).map((i) => [i.path.join("."), i.message]));
}

const butter = { name: "Butter", category: "DAIRY_FAT", baseUnit: "G" } as const;

describe("ingredientSchema", () => {
  it("normalises the name and fills defaults", () => {
    expect(ingredientSchema.parse({ ...butter, name: "  Unsalted   butter " })).toEqual({
      name: "Unsalted butter",
      category: "DAIRY_FAT",
      baseUnit: "G",
      gramsPerUnit: "1.0000",
      lowStockThreshold: "0.0000",
      supplier: null,
      notes: null,
    });
  });

  it("ignores any grams per unit submitted for g", () => {
    expect(ingredientSchema.parse({ ...butter, gramsPerUnit: "37" }).gramsPerUnit).toBe("1.0000");
    expect(ingredientSchema.parse({ ...butter, gramsPerUnit: "abc" }).gramsPerUnit).toBe("1.0000");
  });

  it("defaults ml to 1 g per ml and accepts a density", () => {
    const milk = { name: "Milk", category: "DAIRY_FAT", baseUnit: "ML" } as const;
    expect(ingredientSchema.parse(milk).gramsPerUnit).toBe("1.0000");
    expect(ingredientSchema.parse({ ...milk, gramsPerUnit: "1.03" }).gramsPerUnit).toBe("1.0300");
  });

  it("requires grams per unit for pieces", () => {
    const eggs = { name: "Eggs", category: "EGG", baseUnit: "PIECE" } as const;
    expect(errors(ingredientSchema.safeParse(eggs))).toEqual({
      gramsPerUnit: "Enter the weight of one piece in grams (e.g. egg ≈ 50 g)",
    });
    expect(ingredientSchema.parse({ ...eggs, gramsPerUnit: "50" }).gramsPerUnit).toBe("50.0000");
  });

  it.each(["0", "-5", "1e2", "50.12345", "100000.0001", "NaN"])(
    "rejects grams per unit %j for pieces",
    (gramsPerUnit) => {
      const result = ingredientSchema.safeParse({ ...butter, baseUnit: "PIECE", gramsPerUnit });
      expect(Object.keys(errors(result))).toEqual(["gramsPerUnit"]);
    },
  );

  it("validates the low-stock threshold", () => {
    expect(
      ingredientSchema.parse({ ...butter, lowStockThreshold: "250.5" }).lowStockThreshold,
    ).toBe("250.5000");
    expect(
      Object.keys(errors(ingredientSchema.safeParse({ ...butter, lowStockThreshold: "-1" }))),
    ).toEqual(["lowStockThreshold"]);
  });

  it("rejects an empty or too long name, a bad category and a bad unit", () => {
    const result = ingredientSchema.safeParse({ name: "   ", category: "TOYS", baseUnit: "KG" });
    expect(Object.keys(errors(result)).sort()).toEqual(["baseUnit", "category", "name"]);
    expect(
      Object.keys(errors(ingredientSchema.safeParse({ ...butter, name: "x".repeat(101) }))),
    ).toEqual(["name"]);
  });

  it("strips unknown keys such as stock or cost", () => {
    const parsed = ingredientSchema.parse({ ...butter, stockQty: "999", avgUnitCost: "1" });
    expect(parsed).not.toHaveProperty("stockQty");
    expect(parsed).not.toHaveProperty("avgUnitCost");
  });

  it("updateIngredientSchema adds the id", () => {
    expect(updateIngredientSchema.parse({ ...butter, ingredientId: ID }).ingredientId).toBe(ID);
    expect(updateIngredientSchema.safeParse({ ...butter, ingredientId: "1" }).success).toBe(false);
  });
});

describe("names", () => {
  it("compare case- and space-insensitively", () => {
    expect(normalizeName("  Brown \t sugar ")).toBe("Brown sugar");
    expect(nameKey("Brown  SUGAR")).toBe(nameKey("brown sugar"));
  });
});

describe("baseQtyFromInput (kg → g, L → ml)", () => {
  it.each([
    ["1", "kg", "1000.0000"],
    ["1.5", "kg", "1500.0000"],
    ["0.0001234", "kg", "0.1234"],
    ["2", "l", "2000.0000"],
    ["250", "g", "250.0000"],
    ["12", "piece", "12.0000"],
  ] as const)("%s %s is %s in the base unit", (value, unit, expected) => {
    expect(baseQtyFromInput(value, unit)).toBe(expected);
  });

  it.each([
    ["0", "g"],
    ["-1", "kg"],
    ["1e3", "g"],
    ["0.00001234", "kg"],
    ["1.5", "piece"],
    ["10000000000", "g"],
    ["10000000", "kg"],
  ] as const)("rejects %s %s", (value, unit) => {
    expect(baseQtyFromInput(value, unit)).toBeNull();
  });
});

describe("addPurchaseOptionSchema", () => {
  it("converts the pack size to the base unit", () => {
    expect(
      addPurchaseOptionSchema.parse({
        ingredientId: ID,
        packSize: "1",
        packUnit: "kg",
        latestPrice: "1700",
      }),
    ).toEqual({
      ingredientId: ID,
      label: "",
      packSize: "1000.0000",
      packUnit: "kg",
      latestPrice: "1700.0000",
    });
  });

  it("has an optional price and label", () => {
    const parsed = addPurchaseOptionSchema.parse({
      ingredientId: ID,
      packSize: "500",
      packUnit: "g",
      label: " Anchor ",
    });
    expect(parsed.latestPrice).toBeNull();
    expect(parsed.label).toBe("Anchor");
  });

  it("rejects invalid sizes and prices", () => {
    const result = addPurchaseOptionSchema.safeParse({
      ingredientId: ID,
      packSize: "0",
      packUnit: "g",
      latestPrice: "12.345",
    });
    expect(Object.keys(errors(result)).sort()).toEqual(["latestPrice", "packSize"]);
    expect(
      Object.keys(
        errors(
          addPurchaseOptionSchema.safeParse({ ingredientId: ID, packSize: "", packUnit: "g" }),
        ),
      ),
    ).toEqual(["packSize"]);
    expect(
      Object.keys(
        errors(
          addPurchaseOptionSchema.safeParse({ ingredientId: ID, packSize: "1", packUnit: "cup" }),
        ),
      ),
    ).toEqual(["packUnit"]);
  });
});

const purchase = {
  idempotencyKey: KEY,
  ingredientId: ID,
  purchaseOptionId: ID,
  packs: "2",
  pricePerPack: "1100",
  purchasedOn: "2026-10-01",
};

describe("recordPurchaseSchema", () => {
  it("parses a purchase of a saved pack size", () => {
    expect(recordPurchaseSchema.parse(purchase)).toEqual({
      idempotencyKey: KEY,
      ingredientId: ID,
      purchaseOptionId: ID,
      newPack: null,
      packs: 2,
      pricePerPack: "1100.0000",
      confirmPriceChange: false,
      purchasedOn: "2026-10-01",
      supplier: null,
      notes: null,
    });
  });

  it("parses a new pack size typed in kg", () => {
    const parsed = recordPurchaseSchema.parse({
      ...purchase,
      purchaseOptionId: "new",
      newPackSize: "2.5",
      newPackUnit: "kg",
      saveAsOption: true,
    });
    expect(parsed.purchaseOptionId).toBeNull();
    expect(parsed.newPack).toEqual({
      packSize: "2500.0000",
      packUnit: "kg",
      label: "",
      saveAsOption: true,
    });
  });

  it("requires a size and unit for a new pack", () => {
    expect(
      Object.keys(errors(recordPurchaseSchema.safeParse({ ...purchase, purchaseOptionId: "new" }))),
    ).toEqual(["newPackUnit"]);
    expect(
      Object.keys(
        errors(
          recordPurchaseSchema.safeParse({
            ...purchase,
            purchaseOptionId: "new",
            newPackUnit: "g",
          }),
        ),
      ),
    ).toEqual(["newPackSize"]);
  });

  it.each([
    ["packs", "0"],
    ["packs", "1.5"],
    ["packs", "-1"],
    ["packs", "10001"],
    ["packs", "1e2"],
    ["pricePerPack", "0"],
    ["pricePerPack", "-100"],
    ["pricePerPack", "10.999"],
    ["pricePerPack", "100000000.01"],
    ["purchasedOn", "2026-02-30"],
    ["purchasedOn", "18/10/2026"],
    ["purchasedOn", "2999-01-01"],
    ["purchasedOn", "1999-12-31"],
    ["idempotencyKey", "not-a-uuid"],
    ["purchaseOptionId", "x"],
  ])("rejects %s = %j", (field, value) => {
    expect(
      Object.keys(errors(recordPurchaseSchema.safeParse({ ...purchase, [field]: value }))),
    ).toEqual([field]);
  });

  it("ignores a client-sent total", () => {
    expect(recordPurchaseSchema.parse({ ...purchase, totalCost: "1" })).not.toHaveProperty(
      "totalCost",
    );
  });
});

describe("stockChangeSchema", () => {
  const base = { idempotencyKey: KEY, ingredientId: ID, qty: "1.2", unit: "kg" };

  it("parses opening stock with a cost per kg, stored per gram", () => {
    expect(stockChangeSchema.parse({ ...base, kind: "OPENING", costPer: "2133.3333" })).toEqual({
      idempotencyKey: KEY,
      ingredientId: ID,
      kind: "OPENING",
      unit: "kg",
      qty: "1200.0000",
      unitCost: "2.13333330",
      reason: null,
    });
  });

  it("takes costs per kg for g, per L for ml and per piece for pieces", () => {
    const opening = { ...base, kind: "OPENING" } as const;
    expect(
      stockChangeSchema.parse({ ...opening, unit: "g", qty: "500", costPer: "300" }).unitCost,
    ).toBe("0.30000000");
    expect(
      stockChangeSchema.parse({ ...opening, unit: "ml", qty: "500", costPer: "450" }).unitCost,
    ).toBe("0.45000000");
    expect(
      stockChangeSchema.parse({ ...opening, unit: "l", qty: "1", costPer: "450.5" }).unitCost,
    ).toBe("0.45050000");
    expect(
      stockChangeSchema.parse({ ...opening, unit: "piece", qty: "30", costPer: "60" }).unitCost,
    ).toBe("60.00000000");
    expect(costPerLabel("g")).toBe("kg");
    expect(costPerLabel("l")).toBe("L");
    expect(costPerLabel("piece")).toBe("piece");
  });

  it("requires a cost for opening stock and a reason otherwise", () => {
    expect(Object.keys(errors(stockChangeSchema.safeParse({ ...base, kind: "OPENING" })))).toEqual([
      "costPer",
    ]);
    for (const kind of ["ADJUSTMENT_IN", "ADJUSTMENT_OUT", "WASTE"]) {
      expect(Object.keys(errors(stockChangeSchema.safeParse({ ...base, kind })))).toEqual([
        "reason",
      ]);
    }
  });

  it("drops a cost on outgoing changes", () => {
    const parsed = stockChangeSchema.parse({
      ...base,
      kind: "WASTE",
      costPer: "5",
      reason: "Burnt",
    });
    expect(parsed.unitCost).toBeNull();
  });

  it("lets a positive adjustment default its unit cost", () => {
    expect(
      stockChangeSchema.parse({ ...base, kind: "ADJUSTMENT_IN", reason: "Count" }).unitCost,
    ).toBeNull();
  });

  it("rejects invalid quantities and costs", () => {
    expect(
      Object.keys(
        errors(stockChangeSchema.safeParse({ ...base, kind: "WASTE", qty: "0", reason: "x" })),
      ),
    ).toEqual(["qty"]);
    expect(
      Object.keys(
        errors(stockChangeSchema.safeParse({ ...base, kind: "OPENING", costPer: "1.12345" })),
      ),
    ).toEqual(["costPer"]);
    expect(
      Object.keys(
        errors(
          stockChangeSchema.safeParse({
            ...base,
            unit: "piece",
            qty: "1.5",
            kind: "WASTE",
            reason: "x",
          }),
        ),
      ),
    ).toEqual(["qty"]);
  });
});

describe("reversePurchaseSchema", () => {
  it("requires a reason", () => {
    expect(
      Object.keys(errors(reversePurchaseSchema.safeParse({ purchaseId: ID, reason: " " }))),
    ).toEqual(["reason"]);
    expect(reversePurchaseSchema.parse({ purchaseId: ID, reason: " Wrong item " }).reason).toBe(
      "Wrong item",
    );
  });
});

describe("URL filters", () => {
  it("fall back to defaults on bad values", () => {
    expect(
      ingredientFiltersSchema.parse({ q: " egg ", category: "TOYS", archived: "yes" }),
    ).toEqual({
      q: "egg",
      category: undefined,
      archived: false,
    });
    expect(ingredientFiltersSchema.parse({ category: "EGG", archived: "1" })).toEqual({
      category: "EGG",
      archived: true,
    });
    expect(
      movementFiltersSchema.parse({
        type: "NOPE",
        from: "2026-13-01",
        to: "2026-10-18",
        page: "-3",
      }),
    ).toEqual({
      type: undefined,
      from: undefined,
      to: "2026-10-18",
      page: 1,
    });
    expect(movementFiltersSchema.parse({ type: "WASTE", page: "2" })).toEqual({
      type: "WASTE",
      page: 2,
    });
  });
});

describe("toInputMoney", () => {
  it("shows stored prices with 2 dp", () => {
    expect(toInputMoney("1100.0000")).toBe("1100.00");
    expect(toInputMoney("12.5")).toBe("12.50");
    expect(toInputMoney(null)).toBe("");
  });
});
