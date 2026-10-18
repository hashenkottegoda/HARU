// Integration-test helpers for inventory: factories that go through the real service, and the
// ledger replay invariant from ARCHITECTURE §8.3.
import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  addPurchaseOption,
  createIngredient,
  recordPurchase,
  recordStockChange,
} from "@/features/inventory/service";
import {
  addPurchaseOptionSchema,
  ingredientSchema,
  recordPurchaseSchema,
  stockChangeSchema,
  type IngredientFormInput,
  type PurchaseFormInput,
  type StockChangeFormInput,
} from "@/features/inventory/schemas";
import { Decimal } from "@/lib/decimal";

function unwrap<T>(
  result: { ok: true; data: T } | { ok: false; code: string; message: string },
): T {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.data;
}

let counter = 0;

export async function makeIngredient(
  adminId: string,
  overrides: Partial<IngredientFormInput> = {},
): Promise<string> {
  counter += 1;
  const input = ingredientSchema.parse({
    name: `Ingredient ${counter} ${randomUUID().slice(0, 8)}`,
    category: "OTHER",
    baseUnit: "G",
    ...overrides,
  });
  return unwrap(await createIngredient(input, adminId)).ingredientId;
}

export async function makeOption(
  adminId: string,
  ingredientId: string,
  option: {
    packSize: string;
    packUnit?: "g" | "kg" | "ml" | "l" | "piece";
    latestPrice?: string;
    label?: string;
  },
): Promise<string> {
  const input = addPurchaseOptionSchema.parse({ ingredientId, packUnit: "g", ...option });
  return unwrap(await addPurchaseOption(input, adminId)).optionId;
}

export function purchaseInput(overrides: Partial<PurchaseFormInput> & { ingredientId: string }) {
  return recordPurchaseSchema.parse({
    idempotencyKey: randomUUID(),
    purchaseOptionId: "new",
    newPackUnit: "g",
    packs: "1",
    purchasedOn: "2026-10-01",
    ...overrides,
  } as PurchaseFormInput);
}

export async function buy(
  adminId: string,
  overrides: Partial<PurchaseFormInput> & { ingredientId: string },
) {
  return unwrap(await recordPurchase(purchaseInput(overrides), adminId));
}

type StockChangeOverrides = Partial<StockChangeFormInput> &
  Pick<StockChangeFormInput, "ingredientId" | "kind"> & {
    /**
     * Rs per base unit (per g, ml or piece), as the ledger stores it. Converted here to the
     * form's cost per kg / L / piece, so tests can state the same numbers as ARCH §8.2.
     */
    unitCost?: string;
  };

export function stockChangeInput({ unitCost, ...overrides }: StockChangeOverrides) {
  const unit = overrides.unit ?? "g";
  const costPer =
    unitCost === undefined
      ? overrides.costPer
      : unit === "piece"
        ? unitCost
        : new Decimal(unitCost).times(1000).toFixed();
  return stockChangeSchema.parse({
    idempotencyKey: randomUUID(),
    ...overrides,
    unit,
    costPer,
  } as StockChangeFormInput);
}

export async function changeStock(adminId: string, overrides: StockChangeOverrides) {
  return unwrap(await recordStockChange(stockChangeInput(overrides), adminId));
}

export async function stockOf(prisma: PrismaClient, ingredientId: string) {
  const row = await prisma.ingredient.findUniqueOrThrow({
    where: { id: ingredientId },
    select: { stockQty: true, avgUnitCost: true },
  });
  return { stockQty: row.stockQty.toFixed(4), avgUnitCost: row.avgUnitCost?.toFixed(8) ?? null };
}

/**
 * The ledger replay invariant (ARCH §8.3): for every ingredient, Σ qty_delta = stock_qty, the
 * last avg_unit_cost_after = avg_unit_cost, and each row's stock_after is the running total.
 */
export async function expectLedgerReplays(prisma: PrismaClient): Promise<number> {
  const ingredients = await prisma.ingredient.findMany({
    select: {
      id: true,
      stockQty: true,
      avgUnitCost: true,
      movements: {
        orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
        select: { qtyDelta: true, stockAfter: true, avgUnitCostAfter: true },
      },
    },
  });
  for (const ingredient of ingredients) {
    let running = new Decimal(0);
    for (const movement of ingredient.movements) {
      running = running.plus(movement.qtyDelta.toString());
      expect(running.toFixed(4), `stock_after of ${ingredient.id}`).toBe(
        movement.stockAfter.toFixed(4),
      );
    }
    expect(running.toFixed(4), `Σ qty_delta of ${ingredient.id}`).toBe(
      ingredient.stockQty.toFixed(4),
    );
    // No movements means no stock and no WAC: stock never changes without a movement.
    const lastWac = ingredient.movements.at(-1)?.avgUnitCostAfter.toFixed(8) ?? null;
    expect(ingredient.avgUnitCost?.toFixed(8) ?? null, `WAC of ${ingredient.id}`).toBe(lastWac);
  }
  return ingredients.length;
}
