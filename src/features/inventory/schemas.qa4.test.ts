// QA (M3/M4) independent checks of the inventory Zod schemas: invalid quantities and prices are
// refused on the server, kg/L convert to base units, pieces stay whole (ARCH §4.1–4.2, §9).
import { describe, expect, it } from "vitest";
import {
  addPurchaseOptionSchema,
  baseQtyFromInput,
  ingredientSchema,
  recordPurchaseSchema,
  stockChangeSchema,
} from "./schemas";

const ID = "0199f2a4-6c1e-7b3d-9f00-1234567890ab";
const KEY = "0199f2a4-6c1e-7b3d-9f00-abcdefabcdef";

const purchase = (overrides: Record<string, unknown>) =>
  recordPurchaseSchema.safeParse({
    idempotencyKey: KEY,
    ingredientId: ID,
    purchaseOptionId: ID,
    packs: "2",
    pricePerPack: "1100",
    purchasedOn: "2026-10-01",
    ...overrides,
  });

describe("qa4: baseQtyFromInput", () => {
  it.each([
    ["1.5", "kg", "1500.0000"],
    ["0.25", "l", "250.0000"],
    ["0.0001", "kg", "0.1000"],
    ["1.2345678", "kg", "1234.5678"],
    ["12", "piece", "12.0000"],
    ["12.0", "piece", "12.0000"],
    ["500", "g", "500.0000"],
  ] as const)("%s %s → %s", (value, unit, expected) => {
    expect(baseQtyFromInput(value, unit)).toBe(expected);
  });

  it.each([
    ["0", "g"],
    ["-1", "g"],
    ["1e3", "g"],
    ["NaN", "g"],
    ["1.23456", "g"],
    ["1.23456789", "kg"], // 1234.56789 g has 5 dp
    ["0.5", "piece"],
    ["1.5", "piece"],
    ["10000000", "kg"], // 10 billion g: too big for Decimal(14,4)
    ["", "g"],
  ] as const)("refuses %j %s", (value, unit) => {
    expect(baseQtyFromInput(value, unit)).toBeNull();
  });
});

describe("qa4: recordPurchaseSchema refuses invalid packs and prices", () => {
  it.each(["0", "-1", "1.5", "1e2", "10001", "", " ", "abc", "100000"])("packs %j", (packs) => {
    expect(purchase({ packs }).success).toBe(false);
  });

  it.each(["0", "0.00", "-1", "1100.001", "1,100", "1e3", "NaN", "100000000.01", ""])(
    "pricePerPack %j",
    (pricePerPack) => {
      expect(purchase({ pricePerPack }).success).toBe(false);
    },
  );

  it("accepts the boundaries: 1 and 10,000 packs, Rs. 0.01 and Rs. 100,000,000", () => {
    expect(purchase({ packs: "1", pricePerPack: "0.01" }).success).toBe(true);
    expect(purchase({ packs: "10000", pricePerPack: "100000000" }).success).toBe(true);
  });

  it("refuses a non-UUID idempotency key, a future date and an impossible date", () => {
    expect(purchase({ idempotencyKey: "1" }).success).toBe(false);
    expect(purchase({ purchasedOn: "2999-01-01" }).success).toBe(false);
    expect(purchase({ purchasedOn: "2026-02-30" }).success).toBe(false);
  });

  it("a new pack size of fractional pieces is refused", () => {
    const result = purchase({ purchaseOptionId: "new", newPackSize: "1.5", newPackUnit: "piece" });
    expect(result.success).toBe(false);
  });

  it("ignores client-sent totals, stock and WAC", () => {
    const result = purchase({
      totalCost: "1",
      baseQty: "999",
      avgUnitCost: "0",
      priceChanged: true,
    });
    expect(result.success).toBe(true);
    expect(Object.keys(result.data ?? {})).not.toEqual(
      expect.arrayContaining(["totalCost", "baseQty", "avgUnitCost", "priceChanged"]),
    );
  });
});

describe("qa4: stockChangeSchema", () => {
  const change = (overrides: Record<string, unknown>) =>
    stockChangeSchema.safeParse({
      idempotencyKey: KEY,
      ingredientId: ID,
      kind: "WASTE",
      qty: "10",
      unit: "g",
      reason: "Spilt",
      ...overrides,
    });

  it.each(["0", "-5", "1e2", "NaN", "1.23456"])("refuses qty %j", (qty) => {
    expect(change({ qty }).success).toBe(false);
  });

  it("refuses fractional pieces for waste and opening stock", () => {
    expect(change({ qty: "0.5", unit: "piece" }).success).toBe(false);
    expect(change({ kind: "OPENING", qty: "2.5", unit: "piece", costPer: "60" }).success).toBe(
      false,
    );
  });

  it.each(["-1", "1e3", "NaN", "1.23456"])("refuses an incoming cost of %j", (costPer) => {
    expect(change({ kind: "ADJUSTMENT_IN", costPer }).success).toBe(false);
  });

  it("converts Rs per kg to Rs per g at 8 dp: Rs. 2,133.3333 / kg → 2.13333330", () => {
    const result = change({ kind: "ADJUSTMENT_IN", qty: "1", unit: "kg", costPer: "2133.3333" });
    expect(result.data).toMatchObject({ qty: "1000.0000", unitCost: "2.13333330" });
  });

  it("an unknown kind (e.g. PURCHASE or REVERSAL) can't be posted as a manual change", () => {
    expect(change({ kind: "PURCHASE" }).success).toBe(false);
    expect(change({ kind: "REVERSAL" }).success).toBe(false);
    expect(change({ kind: "BAKING_CONSUMPTION" }).success).toBe(false);
  });
});

describe("qa4: ingredient and option schemas", () => {
  it("accepts a 100-character name and refuses 101", () => {
    const base = { category: "OTHER", baseUnit: "G" };
    expect(ingredientSchema.safeParse({ ...base, name: "a".repeat(100) }).success).toBe(true);
    expect(ingredientSchema.safeParse({ ...base, name: "a".repeat(101) }).success).toBe(false);
  });

  it("g ingredients store grams per unit 1 even if 50 is sent", () => {
    const result = ingredientSchema.parse({
      name: "Flour",
      category: "FLOUR_GRAIN",
      baseUnit: "G",
      gramsPerUnit: "50",
    });
    expect(result.gramsPerUnit).toBe("1.0000");
  });

  it("piece options must be whole; kg options convert", () => {
    expect(
      addPurchaseOptionSchema.safeParse({ ingredientId: ID, packSize: "2.5", packUnit: "piece" })
        .success,
    ).toBe(false);
    expect(
      addPurchaseOptionSchema.parse({ ingredientId: ID, packSize: "0.5", packUnit: "kg" }).packSize,
    ).toBe("500.0000");
  });
});
