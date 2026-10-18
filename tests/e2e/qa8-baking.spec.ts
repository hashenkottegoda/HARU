// QA M8 (independent): confirming in the browser when it can't go through. Every shortage is
// listed at once with focus on the error and nothing deducted; a stale page says to reload;
// "Not yet" returns focus; a confirmed session's stock shows on the ingredient page. Long names,
// overflow and axe at 360 and 1280 (the brief's widths for M8).
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createTestPrisma } from "../helpers/db";
import { SHARED_ADMIN } from "./fixtures/admins";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  gotoReady,
  viewportWidth,
  waitForHydration,
} from "./helpers";

test.describe.configure({ timeout: 120_000 });

async function withPrisma<T>(work: (prisma: ReturnType<typeof createTestPrisma>) => Promise<T>) {
  const prisma = createTestPrisma();
  try {
    return await work(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

type Stocked = { name: string; stock: string; unitCost: string; qty: string };

/**
 * A one-type draft (24 × 50 g of a 600 g dough, 60 min) whose recipe lines are the given gram
 * ingredients, each with opening stock in the ledger as inventory/service records it.
 */
async function seedDraft(lines: Stocked[]) {
  return withPrisma(async (prisma) => {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: SHARED_ADMIN.email } });
    const suffix = randomUUID().slice(0, 6);
    const ingredients = [];
    for (const line of lines) {
      const name = `${line.name} ${suffix}`;
      const ingredient = await prisma.ingredient.create({
        data: {
          name,
          nameKey: name.toLowerCase(),
          category: "OTHER",
          baseUnit: "G",
          gramsPerUnit: "1",
          stockQty: line.stock,
          avgUnitCost: line.unitCost,
          createdById: admin.id,
          movements: {
            create: [
              {
                type: "OPENING",
                qtyDelta: line.stock,
                unitCost: line.unitCost,
                valueDelta: (Number(line.stock) * Number(line.unitCost)).toFixed(4),
                stockAfter: line.stock,
                avgUnitCostAfter: line.unitCost,
                sourceType: "MANUAL",
                idempotencyKey: `qa8-opening:${randomUUID()}`,
                createdById: admin.id,
              },
            ],
          },
        },
      });
      ingredients.push({ id: ingredient.id, name, qty: line.qty });
    }
    const typeName = `QA8 Confirm ${suffix}`;
    const recipe = await prisma.recipe.create({
      data: { name: typeName, nameKey: typeName.toLowerCase(), createdById: admin.id },
    });
    const version = await prisma.recipeVersion.create({
      data: {
        recipeId: recipe.id,
        versionNumber: 1,
        standardCookieWeightG: "50",
        expectedYield: 12,
        estimatedDoughG: "600",
        idempotencyKey: randomUUID(),
        createdById: admin.id,
        lines: {
          create: ingredients.map((i, sortOrder) => ({
            ingredientId: i.id,
            qty: i.qty,
            sortOrder,
          })),
        },
      },
    });
    await prisma.recipe.update({
      where: { id: recipe.id },
      data: { currentVersionId: version.id },
    });
    const session = await prisma.bakingSession.create({
      data: {
        bakedOn: new Date("2026-10-19T00:00:00.000Z"),
        ovenMinutes: 60,
        ovenRateSnapshot: "150",
        idempotencyKey: randomUUID(),
        createdById: admin.id,
        costSnapshots: {
          create: [
            { kind: "ESTIMATED", component: "INGREDIENT", amount: "0", meta: { complete: true } },
            { kind: "ESTIMATED", component: "OVEN", amount: "150" },
          ],
        },
        items: {
          create: [
            {
              recipeVersionId: version.id,
              sortOrder: 0,
              cookieWeightG: "50",
              cookiesProduced: 24,
              doughG: "1200",
              factor: "2",
              costSnapshots: {
                create: [
                  {
                    kind: "ESTIMATED",
                    component: "INGREDIENT",
                    amount: "0",
                    meta: { complete: true },
                  },
                  { kind: "ESTIMATED", component: "OVEN", amount: "150" },
                ],
              },
            },
          ],
        },
      },
    });
    return { sessionId: session.id, ingredients };
  });
}

async function sessionState(sessionId: string) {
  return withPrisma(async (prisma) => ({
    status: (await prisma.bakingSession.findUniqueOrThrow({ where: { id: sessionId } })).status,
    movements: await prisma.stockMovement.count({
      where: { type: "BAKING_CONSUMPTION", sourceId: sessionId },
    }),
  }));
}

async function openConfirm(page: Page, sessionId: string) {
  await gotoReady(page, `/baking/${sessionId}`);
  const trigger = page.getByRole("button", { name: "Confirm session" });
  await waitForHydration(trigger);
  await trigger.click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Confirm this session?" }),
  ).toBeFocused();
}

test.beforeEach(({ page }) => {
  test.skip(![360, 1280].includes(viewportWidth(page)), "M8 QA runs at 360 and 1280");
});

test("lists every shortage at once, focuses the error and deducts nothing", async ({
  page,
}, testInfo) => {
  // Factor 2: flour 500 g → 1,000 g (900 g in stock), sugar 100 g → 200 g (50 g in stock).
  const longName = "QA8 Extra-fine double-sifted cake flour from the far hill country mill";
  const { sessionId, ingredients } = await seedDraft([
    { name: longName, stock: "900", unitCost: "0.8", qty: "500" },
    { name: "QA8 Sugar", stock: "50", unitCost: "1", qty: "100" },
  ]);
  const [flour, sugar] = ingredients;
  if (!flour || !sugar) throw new Error("not seeded");

  await openConfirm(page, sessionId);
  await expect(page.getByText(/Not enough stock for 2 ingredients/)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole("button", { name: "Yes, confirm and deduct stock" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "short in stock" });
  await expect(alert).toHaveText(
    "2 ingredients are short in stock. Record the stock, then confirm again.",
  );
  await expect(alert).toBeFocused();
  await expect(
    page.getByText(`${flour.name}: needs 1,000.0 g, 900.0 g in stock (short by 100.0 g)`),
  ).toBeVisible();
  await expect(
    page.getByText(`${sugar.name}: needs 200.0 g, 50.0 g in stock (short by 150.0 g)`),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
  expect(await sessionState(sessionId)).toEqual({ status: "DRAFT", movements: 0 });
});

test("a page opened before an edit says to reload, and Not yet returns focus", async ({
  page,
}, testInfo) => {
  const { sessionId, ingredients } = await seedDraft([
    { name: "QA8 Flour", stock: "5000", unitCost: "0.8", qty: "600" },
  ]);
  await openConfirm(page, sessionId);
  // Another tab saves the draft meanwhile.
  await withPrisma((prisma) =>
    prisma.bakingSession.update({
      where: { id: sessionId },
      data: { lockVersion: { increment: 1 } },
    }),
  );
  await page.getByRole("button", { name: "Yes, confirm and deduct stock" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "changed after you opened it" });
  await expect(alert).toHaveText(
    "This session was changed after you opened it. Reload to see the latest version.",
  );
  await expect(alert).toBeFocused();
  await expectNoAxeViolations(page, testInfo);
  expect(await sessionState(sessionId)).toEqual({ status: "DRAFT", movements: 0 });

  await page.getByRole("button", { name: "Not yet" }).click();
  await expect(page.getByRole("button", { name: "Confirm session" })).toBeFocused();

  // After a reload it confirms, and the ingredient page shows the stock taken: 5,000 − 1,200 g.
  await openConfirm(page, sessionId);
  await page.getByRole("button", { name: "Yes, confirm and deduct stock" }).click();
  await expect(page.getByText(/^Confirmed: its ingredients were deducted/)).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
  const flour = ingredients[0];
  if (!flour) throw new Error("not seeded");
  await gotoReady(page, `/inventory/${flour.id}`);
  await expect(
    page
      .locator("div")
      .filter({ has: page.locator("dt", { hasText: /^In stock$/ }) })
      .locator("dd")
      .first(),
  ).toHaveText("3.8 kg");
});
