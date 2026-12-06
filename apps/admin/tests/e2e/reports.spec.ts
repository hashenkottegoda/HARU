// M9 + M10: the dashboard (summary, low stock, cost per cookie, quick actions) and the eight
// reports with their date range, reversed sessions badged, overflow and axe. The numbers
// themselves are checked against a hand-worked fixture in tests/integration/reports; other specs
// write to the same database in parallel, so this one asserts only its own seeded rows.
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createTestPrisma } from "../helpers/db";
import { SHARED_ADMIN } from "./fixtures/admins";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  gotoReady,
  viewportWidth,
} from "./helpers";

test.describe.configure({ timeout: 90_000 });

const REPORT_SLUGS = [
  "recipe-costs",
  "cookie-costs",
  "session-costs",
  "oven-costs",
  "consumption",
  "production",
  "price-history",
  "estimated-vs-actual",
] as const;

const displayDay = (day: string) =>
  new Intl.DateTimeFormat("en-LK", { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${day}T00:00:00.000Z`),
  );

/** A random baking day far from other specs' dates, so a range of one day holds only ours. */
function randomDay(): string {
  const year = 2000 + Math.floor(Math.random() * 90);
  const month = 1 + Math.floor(Math.random() * 12);
  const day = 1 + Math.floor(Math.random() * 28);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * A flour with no stock under a 1,000 g low-stock level (one purchase row for the price history,
 * no movement) and a cookie type of 600 g flour baked
 * twice on `bakedOn` as 24 × 50 g: one session confirmed and one confirmed then reversed. Each is
 * Rs. 600 of flour + Rs. 225 of oven (90 min at Rs. 150). Confirming is done the way the service
 * does it (D-46): item costs while a draft, then the status in one statement.
 */
async function seedSessions(name: string, bakedOn: string) {
  const prisma = createTestPrisma();
  try {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: SHARED_ADMIN.email } });
    // A long name with no break points: every report must still fit a phone (C3 found two that
    // didn't).
    const flourName = `Flour${"Chocolatechipwalnut".repeat(4)} ${name}`;
    const flour = await prisma.ingredient.create({
      data: {
        name: flourName,
        nameKey: flourName.toLowerCase(),
        category: "FLOUR_GRAIN",
        baseUnit: "G",
        gramsPerUnit: "1",
        lowStockThreshold: "1000",
        createdById: admin.id,
      },
    });
    const recipe = await prisma.recipe.create({
      data: { name, nameKey: name.toLowerCase(), createdById: admin.id },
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
        lines: { create: [{ ingredientId: flour.id, qty: "600", sortOrder: 0 }] },
      },
    });
    await prisma.recipe.update({
      where: { id: recipe.id },
      data: { currentVersionId: version.id },
    });
    const ids: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const session = await prisma.bakingSession.create({
        data: {
          bakedOn: new Date(`${bakedOn}T00:00:00.000Z`),
          ovenMinutes: 90,
          ovenRateSnapshot: "150",
          idempotencyKey: randomUUID(),
          createdById: admin.id,
          items: {
            create: [
              {
                recipeVersionId: version.id,
                sortOrder: 0,
                cookieWeightG: "50",
                cookiesProduced: 24,
                wasteCount: 2,
                doughG: "1200",
                factor: "2",
                ingredientCost: "600",
                ovenCost: "225",
                totalCost: "825",
                costPerCookie: "34.375",
                costPerSaleable: "37.5",
                costSnapshots: {
                  create: [
                    {
                      kind: "ESTIMATED",
                      component: "INGREDIENT",
                      amount: "580",
                      perCookie: "24.1667",
                      meta: { complete: true },
                    },
                    { kind: "ESTIMATED", component: "OVEN", amount: "225", perCookie: "9.375" },
                  ],
                },
              },
            ],
          },
        },
      });
      await prisma.$executeRaw`UPDATE baking_sessions SET status = 'CONFIRMED',
        confirmed_at = now(), confirmed_by_id = ${admin.id}, confirmed_xact = pg_current_xact_id(),
        oven_cost = 225, ingredient_cost = 600, total_cost = 825, total_cookies = 24,
        cost_per_cookie = 34.375 WHERE id = ${session.id}`;
      ids.push(session.id);
    }
    await prisma.$executeRaw`UPDATE baking_sessions SET status = 'REVERSED', reversed_at = now(),
      reversed_by_id = ${admin.id}, reversal_reason = 'Recorded twice' WHERE id = ${ids[1]}`;
    await prisma.ingredientPurchase.create({
      data: {
        ingredientId: flour.id,
        purchasedOn: new Date(`${bakedOn}T00:00:00.000Z`),
        packSize: "1000",
        packs: 1,
        pricePerPack: "500",
        totalCost: "500",
        baseQty: "1000",
        idempotencyKey: randomUUID(),
        createdById: admin.id,
      },
    });
    return { flourId: flour.id, flourName, recipeId: recipe.id };
  } finally {
    await prisma.$disconnect();
  }
}

test("the dashboard shows the summary, low stock and cost per cookie, and its quick actions work", async ({
  page,
}, testInfo) => {
  const name = `Dash ${randomUUID().slice(0, 6)}`;
  const { flourName } = await seedSessions(name, randomDay());

  await gotoReady(page, "/");
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  for (const label of ["Ingredients", "Low on stock", "Stock value", "Cookies, all time"]) {
    await expect(
      page.getByRole("term").filter({ hasText: new RegExp(`^${label}$`) }),
    ).toBeVisible();
  }
  const lowStock = page.getByRole("region", { name: "Low stock" });
  await expect(lowStock.getByRole("link", { name: flourName })).toBeVisible();
  const costs = page.getByRole("region", { name: "Estimated cost per cookie" });
  // The flour has no price yet, so the cost leaves it out and says so.
  const type = costs.getByRole("listitem").filter({ hasText: name });
  await expect(type).toContainText("Rs. 0.00");
  await expect(type).toContainText("(some ingredients have no price)");
  await expect(page.getByRole("region", { name: "Recent baking sessions" })).toBeVisible();
  // With data in the cards, every link and button is still a 44 px target (ARCH §7.5).
  const small = await page.getByRole("main").evaluate((main) =>
    [...main.querySelectorAll<HTMLElement>("a[href], button")]
      .filter((el) => el.offsetParent !== null)
      .map((el) => ({ text: el.textContent?.trim(), r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width < 44 || r.height < 44)
      .map(({ text, r }) => `${text} ${Math.round(r.width)}×${Math.round(r.height)}`),
  );
  expect(small).toEqual([]);
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  const actions = page.getByRole("region", { name: "Quick actions" });
  await actions.getByRole("link", { name: "Record a baking session" }).click();
  await expect(page).toHaveURL("/baking/new");
  await gotoReady(page, "/");
  await actions.getByRole("link", { name: "Calculate a recipe" }).click();
  await expect(page).toHaveURL("/calculator");
  await gotoReady(page, "/");
  await actions.getByRole("link", { name: "Add stock" }).click();
  await expect(page).toHaveURL("/inventory/purchases/new");
});

test("every report opens with its date range, badges the reversed session and fits the page", async ({
  page,
}, testInfo) => {
  test.skip(![360, 1920].includes(viewportWidth(page)), "reports run at 360 and 1920 (M10)");
  const name = `Report ${randomUUID().slice(0, 6)}`;
  const day = randomDay();
  await seedSessions(name, day);

  await gotoReady(page, "/reports");
  for (const slug of REPORT_SLUGS) {
    await expect(page.locator(`a[href="/reports/${slug}"]`)).toBeVisible();
  }
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  for (const slug of REPORT_SLUGS) {
    await gotoReady(page, `/reports/${slug}?from=${day}&to=${day}`);
    await expect(page.getByRole("search", { name: "Filter the report" })).toBeVisible();
    await expect(page.getByLabel(/ from$/)).toHaveValue(day);
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page, testInfo);
  }

  // Session reports list both sessions, the reversed one badged, and total only the other.
  await gotoReady(page, `/reports/session-costs?from=${day}&to=${day}`);
  await expect(page.getByRole("link", { name: `Baking on ${displayDay(day)}` })).toHaveCount(2);
  // Phones show cards and wider screens the table: count only what is on screen.
  await expect(page.getByText("Reversed", { exact: true }).filter({ visible: true })).toHaveCount(
    1,
  );
  const totals = page.getByRole("region", { name: "Totals" });
  const total = (label: string) =>
    totals
      .getByRole("term")
      .filter({ hasText: new RegExp(`^${label}$`) })
      .locator("xpath=following-sibling::dd[1]");
  await expect(total("Confirmed sessions")).toHaveText("1");
  await expect(total("Total cost")).toHaveText("Rs. 825.00");
  await expect(total("Cost per cookie")).toHaveText("Rs. 34.38");

  // Estimated Rs. 805 against actual Rs. 825: +Rs. 20.00 (+2.5 %).
  await gotoReady(page, `/reports/estimated-vs-actual?from=${day}&to=${day}`);
  await expect(total("Difference")).toHaveText("+Rs. 20.00");
  await expect(total("Difference %")).toHaveText("+2.5 %");

  // A range given backwards is read the right way round; "Clear" goes back to all time.
  await gotoReady(page, `/reports/production?from=${day}&to=2000-01-01`);
  await expect(page.getByLabel("Baked to")).toHaveValue(day);
  await page.getByRole("link", { name: "Clear" }).click();
  await expect(page).toHaveURL("/reports/production");
});
