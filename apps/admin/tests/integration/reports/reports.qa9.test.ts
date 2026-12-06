// Independent QA for M9 + M10 (2026-10-19). Each test is one defect against the plan and
// ARCHITECTURE; expected values are worked out by hand in the comments.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setIngredientArchived } from "@/features/inventory/service";
import {
  consumptionReport,
  inventorySummary,
  priceHistoryReport,
} from "@/features/reports/queries";
import { priceHistoryFiltersSchema, reportRangeSchema } from "@/features/reports/schemas";
import { Decimal } from "@haru/domain/decimal";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin } from "../../helpers/auth";
import { buy, changeStock, makeIngredient, makeOption } from "../../helpers/inventory";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prisma = createTestPrisma();
let adminId: string;
let flour: string;
const purchases = {} as Record<"big1" | "small" | "big2", string>;

const same = (actual: string | null | undefined, expected: string) =>
  expect(
    actual !== null && actual !== undefined && new Decimal(actual).eq(expected),
    `${actual} = ${expected}`,
  ).toBe(true);

beforeAll(async () => {
  await prisma.$executeRaw`TRUNCATE recipes, recipe_versions, recipe_ingredients, recipe_calculations, cost_snapshots, baking_sessions, baking_session_items, baking_consumption, ingredients, purchase_options, ingredient_purchases, stock_movements, settings CASCADE`;
  adminId = (await newAdmin({ name: "QA9" })).id;

  // Flour with two saved pack sizes: a 5 kg sack and a 1 kg bag.
  flour = await makeIngredient(adminId, { name: "QA9 Flour", category: "FLOUR_GRAIN" });
  const sack = await makeOption(adminId, flour, { packSize: "5000", label: "Sack" });
  const bag = await makeOption(adminId, flour, { packSize: "1000", label: "Bag" });
  purchases.big1 = (
    await buy(adminId, {
      ingredientId: flour,
      purchaseOptionId: sack,
      pricePerPack: "4000",
      purchasedOn: "2026-10-01",
    })
  ).purchaseId;
  purchases.small = (
    await buy(adminId, {
      ingredientId: flour,
      purchaseOptionId: bag,
      pricePerPack: "1000",
      purchasedOn: "2026-10-02",
    })
  ).purchaseId;
  purchases.big2 = (
    await buy(adminId, {
      ingredientId: flour,
      purchaseOptionId: sack,
      pricePerPack: "4400",
      confirmPriceChange: true,
      purchasedOn: "2026-10-03",
    })
  ).purchaseId;

  // Sugar: 1,000 g at Rs. 500 (0.50/g), 100 g wasted, then archived with 900 g still in stock.
  const sugar = await makeIngredient(adminId, { name: "QA9 Sugar", category: "SUGAR_SWEETENER" });
  await buy(adminId, {
    ingredientId: sugar,
    newPackSize: "1000",
    pricePerPack: "500",
    purchasedOn: "2026-10-01",
  });
  await changeStock(adminId, {
    ingredientId: sugar,
    kind: "WASTE",
    qty: "100",
    unit: "g",
    reason: "Spilled",
    idempotencyKey: randomUUID(),
  });
  const archived = await setIngredientArchived(sugar, true);
  expect(archived.ok).toBe(true);
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("QA9 D1: price changes are compared per purchase option (M10 task 7)", () => {
  it("compares a sack's new price with the last sack, not with a 1 kg bag bought in between", async () => {
    // M10 task 7: "purchase prices per option over time". Sack 0.80/g on 10-01, bag 1.00/g on
    // 10-02, sack 0.88/g on 10-03. Per option: the second sack is +10 % on the first sack, and
    // the bag is the first purchase of its option (no comparison). Comparing across pack sizes
    // instead gives the bag +25 % and the second sack −12 %.
    const report = await priceHistoryReport(priceHistoryFiltersSchema.parse({ ingredient: flour }));
    const byId = Object.fromEntries(report.purchases.map((row) => [row.id, row]));
    expect(byId[purchases.small]?.changePercent ?? null).toBeNull();
    same(byId[purchases.big2]?.changePercent, "10");
  });
});

describe("QA9 D2: one stock value (M9 card, report 5)", () => {
  it("values all stock held, the same on the dashboard and in the consumption report", async () => {
    // Flour 11,000 g at WAC (4,000 + 1,000 + 4,400) / 11,000 = 0.85454545 (8 dp) = 9,399.99995.
    // Sugar is archived but still holds 900 g at 0.50 = 450 (archiving is allowed with stock).
    // Σ stock × WAC = 9,849.99995. The consumption report lists sugar (it was wasted in range)
    // and counts its value; the dashboard card leaves archived ingredients out (9,399.99995),
    // so the two "stock value now" figures disagree.
    const all = reportRangeSchema.parse({});
    const [summary, consumption] = await Promise.all([inventorySummary(), consumptionReport(all)]);
    same(consumption.totals.stockValue, "9849.99995");
    same(summary.stockValue, consumption.totals.stockValue);
  });
});
