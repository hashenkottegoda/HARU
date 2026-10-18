// M7 tasks T7.3–T7.4: the baking session list (status and date filters), the read-only session
// view with cancelling a draft, and the draft editor's live estimate (G-07, G-09 in the UI), at 4
// widths with overflow and axe checks. The list test seeds its draft straight into the database,
// as the draft service (T7.2) would save it.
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

test.describe.configure({ timeout: 90_000 });

/**
 * One cookie type (600 g flour, base 600 g) baked as 24 × 50 g with 2 wasted, 90 min in the oven
 * at Rs. 150/h: ingredients Rs. 600 (1,200 g × Rs. 0.50), oven Rs. 225 (G-07/G-09: all of it).
 */
async function seedDraft(name: string, bakedOn: string) {
  const prisma = createTestPrisma();
  try {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: SHARED_ADMIN.email } });
    const flourName = `Flour ${randomUUID().slice(0, 6)}`;
    const flour = await prisma.ingredient.create({
      data: {
        name: flourName,
        nameKey: flourName.toLowerCase(),
        category: "FLOUR_GRAIN",
        baseUnit: "G",
        gramsPerUnit: "1",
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
    const session = await prisma.bakingSession.create({
      data: {
        bakedOn: new Date(`${bakedOn}T00:00:00.000Z`),
        ovenMinutes: 90,
        ovenRateSnapshot: "150",
        ovenTemperatureC: 180,
        notes: "Two trays on the middle shelf",
        idempotencyKey: randomUUID(),
        createdById: admin.id,
        costSnapshots: {
          create: [
            {
              kind: "ESTIMATED",
              component: "INGREDIENT",
              amount: "600",
              perCookie: "25",
              meta: { complete: true },
            },
            {
              kind: "ESTIMATED",
              component: "OVEN",
              amount: "225",
              perCookie: "9.375",
              meta: { minutes: 90, ovenRate: "150" },
            },
          ],
        },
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
              costSnapshots: {
                create: [
                  {
                    kind: "ESTIMATED",
                    component: "INGREDIENT",
                    amount: "600",
                    perCookie: "25",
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
    return session.id;
  } finally {
    await prisma.$disconnect();
  }
}

const figure = (page: Page, label: string) =>
  // The session's stats: the first list of terms (item cards on phones repeat some labels).
  page
    .getByRole("main")
    .locator("dl")
    .first()
    .getByRole("term")
    .filter({ hasText: new RegExp(`^${label}$`) })
    .locator("xpath=following-sibling::dd[1]");

/** The session's row (table) or card (phones). */
function sessionEntry(page: Page, name: string) {
  return page
    .getByRole("main")
    .locator("tr, li")
    .filter({ hasText: `${name} v1` })
    .filter({ visible: true });
}

test("lists and filters sessions, shows a draft read-only, and cancels it", async ({
  page,
}, testInfo) => {
  const name = `Session Cookie ${randomUUID().slice(0, 6)}`;
  const id = await seedDraft(name, "2031-03-14");

  await gotoReady(page, "/baking");
  const entry = sessionEntry(page, name);
  await expect(entry).toHaveCount(1);
  await expect(entry.getByText("Draft", { exact: true })).toBeVisible();
  // Rs. 825 / 24 = Rs. 34.375 → Rs. 34.38, an estimate.
  await expect(entry.getByText("Rs. 34.38")).toBeVisible();
  await expect(entry.getByText("1 h 30 min")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  // Filters: a day range around the session keeps it, another status or range hides it.
  const status = page.getByRole("combobox", { name: "Status" });
  await waitForHydration(status);
  await gotoReady(page, "/baking?from=2031-03-14&to=2031-03-14&status=DRAFT");
  await expect(page.getByRole("combobox", { name: "Status" })).toHaveValue("DRAFT");
  await expect(page.getByLabel("Baked from")).toHaveValue("2031-03-14");
  await expect(sessionEntry(page, name)).toHaveCount(1);
  await gotoReady(page, "/baking?status=CANCELLED&from=2031-03-14&to=2031-03-14");
  await expect(sessionEntry(page, name)).toHaveCount(0);
  // Other tests (and other widths) bake on other days, never on this one.
  await gotoReady(page, "/baking?from=2099-12-31&to=2099-12-31");
  await expect(
    page.getByRole("heading", { level: 2, name: "No sessions match these filters" }),
  ).toBeVisible();
  await gotoReady(page, "/baking?from=2031-03-15");
  await expect(sessionEntry(page, name)).toHaveCount(0);

  // The filter form submits to the URL.
  await gotoReady(page, "/baking");
  const select = page.getByRole("combobox", { name: "Status" });
  await waitForHydration(select);
  await select.selectOption("CANCELLED");
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page).toHaveURL(/status=CANCELLED/);
  await page.getByRole("link", { name: "Clear" }).click();
  await expect(page).toHaveURL(/\/baking$/);

  // The view: estimates per item and for the session, read-only.
  await gotoReady(page, `/baking/${id}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Baking on Mar 14, 2031" }),
  ).toBeVisible();
  await expect(figure(page, "Oven time")).toHaveText("1 h 30 min");
  await expect(figure(page, "Oven rate \\(per hour\\)")).toHaveText("Rs. 150.00");
  await expect(figure(page, "Temperature")).toHaveText("180 °C");
  await expect(figure(page, "Cookies produced")).toHaveText("24");
  await expect(figure(page, "Saleable")).toHaveText("22");
  await expect(figure(page, "Oven cost")).toHaveText("Rs. 225.00");
  await expect(figure(page, "Total cost \\(est\\.\\)")).toHaveText("Rs. 825.00");
  await expect(figure(page, "Cost per cookie \\(est\\.\\)")).toHaveText("Rs. 34.38");
  // Rs. 825 / 22 = Rs. 37.50, for information.
  await expect(figure(page, "Cost per saleable cookie \\(est\\.\\)")).toHaveText("Rs. 37.50");
  const item = page
    .getByRole("main")
    .locator("tr, li")
    .filter({ hasText: `${name} · v1` })
    .filter({ visible: true });
  await expect(item.getByText("Rs. 600.00")).toBeVisible();
  await expect(item.getByText("Rs. 34.38")).toBeVisible();
  await expect(page.getByText("Two trays on the middle shelf")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  // Cancel, with an inline confirmation; "Keep draft" backs out and returns focus.
  const cancel = page.getByRole("button", { name: "Cancel draft" });
  await waitForHydration(cancel);
  await cancel.click();
  await expect(page.getByText(/^Cancel this draft\?/)).toBeFocused();
  await page.getByRole("button", { name: "Keep draft" }).click();
  await expect(page.getByRole("button", { name: "Cancel draft" })).toBeFocused();
  await page.getByRole("button", { name: "Cancel draft" }).click();
  await expectNoAxeViolations(page, testInfo);
  await page.getByRole("button", { name: "Yes, cancel draft" }).click();
  await expect(page.getByText(/cancelled .* by /)).toBeVisible();
  await expect(page.getByText("Cancelled: kept for the record. It used no stock.")).toBeVisible();
  await expect(page.getByRole("button", { name: /cancel draft/i })).toHaveCount(0);

  await gotoReady(page, "/baking?status=CANCELLED&from=2031-03-14&to=2031-03-14");
  await expect(sessionEntry(page, name).getByText("Cancelled", { exact: true })).toBeVisible();
});

test("a malformed session id is a 404 and an unknown one shows not found", async ({ page }) => {
  expect((await page.goto("/baking/nope"))?.status()).toBe(404);
  await gotoReady(page, `/baking/${randomUUID()}`);
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
});

/** Two flour-only cookie types priced at Rs. 0.80/g from a pack, with nothing in stock. */
async function seedCookieTypes(suffix: string) {
  const prisma = createTestPrisma();
  try {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: SHARED_ADMIN.email } });
    const flourName = `Flour ${suffix}`;
    const flour = await prisma.ingredient.create({
      data: {
        name: flourName,
        nameKey: flourName.toLowerCase(),
        category: "FLOUR_GRAIN",
        baseUnit: "G",
        gramsPerUnit: "1",
        createdById: admin.id,
        purchaseOptions: {
          create: [
            {
              packSize: "1000",
              latestPrice: "800",
              latestPriceAt: new Date(),
              createdById: admin.id,
            },
          ],
        },
      },
    });
    const make = async (name: string, doughG: string, weightG: string) => {
      const recipe = await prisma.recipe.create({
        data: { name, nameKey: name.toLowerCase(), createdById: admin.id },
      });
      const version = await prisma.recipeVersion.create({
        data: {
          recipeId: recipe.id,
          versionNumber: 1,
          standardCookieWeightG: weightG,
          expectedYield: 12,
          estimatedDoughG: doughG,
          idempotencyKey: randomUUID(),
          createdById: admin.id,
          lines: { create: [{ ingredientId: flour.id, qty: doughG, sortOrder: 0 }] },
        },
      });
      await prisma.recipe.update({
        where: { id: recipe.id },
        data: { currentVersionId: version.id },
      });
      return version.id;
    };
    const small = await make(`Small ${suffix}`, "600", "50");
    const large = await make(`Large ${suffix}`, "900", "75");
    return { flourName, small, large, adminId: admin.id };
  } finally {
    await prisma.$disconnect();
  }
}

/** Movements of one ingredient: other tests (and the other worker) move other stock meanwhile. */
async function movementCount(ingredientName: string) {
  const prisma = createTestPrisma();
  try {
    return await prisma.stockMovement.count({ where: { ingredient: { name: ingredientName } } });
  } finally {
    await prisma.$disconnect();
  }
}

/** The estimate's row (table) or card (phones) for one cookie type. */
function estimateEntry(page: Page, label: string) {
  return page
    .getByRole("main")
    .locator("tr, li")
    .filter({ hasText: label })
    .filter({ has: page.getByText(/^Rs\. /) })
    .filter({ visible: true });
}

test("records a two-type draft with the oven split by dough weight (G-07), then edits it", async ({
  page,
}, testInfo) => {
  const suffix = randomUUID().slice(0, 6);
  const { flourName } = await seedCookieTypes(suffix);
  const movementsBefore = await movementCount(flourName);

  await gotoReady(page, "/baking");
  const newSession = page.getByRole("link", { name: "New session" });
  await waitForHydration(newSession);
  await newSession.click();
  await expect(page.getByRole("heading", { level: 1, name: "New baking session" })).toBeVisible();
  await expect(
    page.getByText(/Oven rate for this session: Rs\. [\d,]+\.\d{2} per hour/),
  ).toBeVisible();

  const hours = page.getByRole("textbox", { name: "Oven time: hours" });
  await waitForHydration(hours);
  await hours.fill("1");
  await page.getByRole("textbox", { name: /^Oven time: minutes/ }).fill("30");
  const types = page.getByRole("combobox", { name: "Cookie type and version" });
  await types.first().selectOption({ label: `Small ${suffix} · v1 (current)` });
  // The recipe's standard weight and yield fill in.
  await expect(page.getByRole("textbox", { name: /^Raw weight per cookie/ }).first()).toHaveValue(
    "50",
  );
  await expect(page.getByRole("textbox", { name: "Cookies produced" }).first()).toHaveValue("12");
  await page.getByRole("button", { name: "Add a cookie type" }).click();
  await expect(types.nth(1)).toBeFocused();
  await types.nth(1).selectOption({ label: `Large ${suffix} · v1 (current)` });
  await page.getByRole("textbox", { name: "Of these, wasted" }).nth(1).fill("2");

  // The oven rate comes from settings (another spec may change it): G-07's split is 600 : 900.
  const rateText = await page
    .getByText(/Oven rate for this session/)
    .locator("strong")
    .textContent();
  const rate = Number(/([\d,]+\.\d{2})/.exec(rateText ?? "")?.[1]?.replace(/,/g, ""));
  const oven = 1.5 * rate;
  const money = (value: number) =>
    `Rs. ${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const estimate = page.getByRole("region", { name: "Estimate" });
  const stats = (label: string) =>
    estimate
      .locator("dl")
      .first()
      .getByRole("term")
      .filter({ hasText: new RegExp(`^${label}$`) })
      .locator("xpath=following-sibling::dd[1]");
  await expect(stats("Raw dough")).toHaveText("1,500.0 g");
  await expect(stats("Saleable")).toHaveText("22");
  await expect(stats("Ingredient cost")).toHaveText("Rs. 1,200.00");
  await expect(stats("Oven cost")).toHaveText(money(oven));
  await expect(
    estimateEntry(page, `Small ${suffix} · v1`).getByText(money(oven * 0.4)),
  ).toBeVisible();
  await expect(
    estimateEntry(page, `Large ${suffix} · v1`).getByText(money(oven * 0.6)),
  ).toBeVisible();
  // Nothing in stock: a warning, not a block.
  await expect(
    estimate.getByText(`${flourName}: short by 1,500.0 g`, { exact: false }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  // Waste above cookies produced is refused, with the summary focused.
  const waste = page.getByRole("textbox", { name: "Of these, wasted" }).first();
  await waste.fill("13");
  await page.getByRole("button", { name: "Save draft" }).click();
  const summary = page.getByRole("heading", { level: 2, name: "Please fix 1 problem" });
  await expect(summary).toBeVisible();
  await expect(
    page.getByRole("link", { name: /waste: Waste can't be more than the cookies produced/ }),
  ).toBeVisible();
  await waste.fill("0");

  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/baking\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: /^Baking on / })).toBeVisible();
  await expect(figure(page, "Oven cost")).toHaveText(money(oven));
  await expect(figure(page, "Saleable")).toHaveText("22");
  await expect(figure(page, "Total cost \\(est\\.\\)")).toHaveText(money(1200 + oven));

  // Edit: 45 minutes now, so G-09-style one-type numbers aren't needed; the split stays 40 : 60.
  await page.getByRole("link", { name: "Edit draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Edit draft" })).toBeVisible();
  const editHours = page.getByRole("textbox", { name: "Oven time: hours" });
  await waitForHydration(editHours);
  await expect(editHours).toHaveValue("1");
  await expect(page.getByRole("textbox", { name: "Of these, wasted" }).nth(1)).toHaveValue("2");
  await editHours.fill("0");
  await page.getByRole("textbox", { name: /^Oven time: minutes/ }).fill("45");
  // Remove the large type: a single type takes all of the oven (G-09).
  await page.getByRole("button", { name: `Remove Large ${suffix} v1` }).click();
  await expect(page.getByRole("button", { name: "Add a cookie type" })).toBeFocused();
  await expect(stats("Oven cost")).toHaveText(money(0.75 * rate));
  await expect(
    estimateEntry(page, `Small ${suffix} · v1`)
      .getByText(money(0.75 * rate))
      .first(),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/baking\/[0-9a-f-]{36}$/);
  await expect(figure(page, "Oven time")).toHaveText("45 min");
  await expect(figure(page, "Oven cost")).toHaveText(money(0.75 * rate));
  await expect(figure(page, "Cookies produced")).toHaveText("12");

  expect(await movementCount(flourName)).toBe(movementsBefore);
});

test("starts a draft from a saved calculation", async ({ page }, testInfo) => {
  const suffix = randomUUID().slice(0, 6);
  const { small, adminId } = await seedCookieTypes(suffix);
  // A saved calculation of 24 × 70 g with a 90 minute expected oven time (as T6.3 saves it).
  const prisma = createTestPrisma();
  const calculation = await prisma.recipeCalculation
    .create({
      data: {
        name: `Market ${suffix}`,
        recipeVersionId: small,
        cookies: 24,
        cookieWeightG: "70",
        totalDoughG: "1680",
        factor: "2.8",
        expectedOvenMinutes: 90,
        lines: [],
        ingredientCost: "1344",
        costPerCookie: "65.375",
        idempotencyKey: randomUUID(),
        createdById: adminId,
        costSnapshots: {
          create: [
            {
              kind: "ESTIMATED",
              component: "INGREDIENT",
              amount: "1344",
              meta: { complete: true },
            },
          ],
        },
      },
    })
    .finally(() => prisma.$disconnect());

  await gotoReady(page, `/calculator/${calculation.id}`);
  const start = page.getByRole("link", { name: "Start a baking session" });
  await waitForHydration(start);
  await start.click();
  await expect(page).toHaveURL(`/baking/new?calculation=${calculation.id}`);
  await expect(page.getByText(`Started from "Market ${suffix}"`, { exact: false })).toBeVisible();
  const type = page.getByRole("combobox", { name: "Cookie type and version" });
  await waitForHydration(type);
  await expect(type.locator("option:checked")).toHaveText(`Small ${suffix} · v1 (current)`);
  await expect(page.getByRole("textbox", { name: /^Raw weight per cookie/ })).toHaveValue("70");
  await expect(page.getByRole("textbox", { name: "Cookies produced" })).toHaveValue("24");
  await expect(page.getByRole("textbox", { name: "Oven time: hours" })).toHaveValue("1");
  await expect(page.getByRole("textbox", { name: /^Oven time: minutes/ })).toHaveValue("30");
  // 24 × 70 g = 1,680 g of flour at Rs. 0.80 = Rs. 1,344.00 at today's price.
  const estimate = page.getByRole("region", { name: "Estimate" });
  await expect(
    estimate
      .locator("dl")
      .first()
      .getByRole("term")
      .filter({ hasText: /^Ingredient cost$/ })
      .locator("xpath=following-sibling::dd[1]"),
  ).toHaveText("Rs. 1,344.00");
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/baking\/[0-9a-f-]{36}$/);
  await expect(figure(page, "Cookies produced")).toHaveText("24");
  await expect(figure(page, "Raw dough")).toHaveText("1,680.0 g");
  await expect(figure(page, "Oven time")).toHaveText("1 h 30 min");
});

/** A one-type draft (24 × 50 g of a 600 g flour dough, 90 min) with 5,000 g flour in stock at Rs. 0.80/g. */
async function seedStockedDraft(suffix: string) {
  const prisma = createTestPrisma();
  try {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: SHARED_ADMIN.email } });
    const flourName = `Stocked flour ${suffix}`;
    const flour = await prisma.ingredient.create({
      data: {
        name: flourName,
        nameKey: flourName.toLowerCase(),
        category: "FLOUR_GRAIN",
        baseUnit: "G",
        gramsPerUnit: "1",
        stockQty: "5000",
        avgUnitCost: "0.8",
        createdById: admin.id,
        // Opening stock in the ledger, as inventory/service records it.
        movements: {
          create: [
            {
              type: "OPENING",
              qtyDelta: "5000",
              unitCost: "0.8",
              valueDelta: "4000",
              stockAfter: "5000",
              avgUnitCostAfter: "0.8",
              sourceType: "MANUAL",
              idempotencyKey: `e2e-opening:${suffix}`,
              createdById: admin.id,
            },
          ],
        },
      },
    });
    const name = `Confirm Cookie ${suffix}`;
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
    const session = await prisma.bakingSession.create({
      data: {
        bakedOn: new Date("2026-10-19T00:00:00.000Z"),
        ovenMinutes: 90,
        ovenRateSnapshot: "150",
        idempotencyKey: randomUUID(),
        createdById: admin.id,
        costSnapshots: {
          create: [
            { kind: "ESTIMATED", component: "INGREDIENT", amount: "960", meta: { complete: true } },
            { kind: "ESTIMATED", component: "OVEN", amount: "225" },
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
                    amount: "960",
                    meta: { complete: true },
                  },
                  { kind: "ESTIMATED", component: "OVEN", amount: "225" },
                ],
              },
            },
          ],
        },
      },
    });
    return { sessionId: session.id, flourId: flour.id, flourName };
  } finally {
    await prisma.$disconnect();
  }
}

async function stockQty(ingredientId: string) {
  const prisma = createTestPrisma();
  try {
    return (
      await prisma.ingredient.findUniqueOrThrow({ where: { id: ingredientId } })
    ).stockQty.toFixed(1);
  } finally {
    await prisma.$disconnect();
  }
}

test("confirms a draft, reverses it with a reason and duplicates it as a new draft", async ({
  page,
}, testInfo) => {
  test.skip(![360, 1280].includes(viewportWidth(page)), "journeys run at 360 and 1280 (ARCH §8.4)");
  const suffix = randomUUID().slice(0, 6);
  const { sessionId, flourId, flourName } = await seedStockedDraft(suffix);

  await gotoReady(page, `/baking/${sessionId}`);
  const confirm = page.getByRole("button", { name: "Confirm session" });
  await waitForHydration(confirm);
  await confirm.click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Confirm this session?" }),
  ).toBeFocused();
  const row = page.getByRole("row").filter({ hasText: flourName });
  await expect(row.getByRole("cell").nth(0)).toHaveText("1,200.0 g");
  await expect(row.getByRole("cell").nth(1)).toHaveText("5,000.0 g");
  await expect(row.getByRole("cell").nth(2)).toHaveText("3,800.0 g");
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
  await page.getByRole("button", { name: "Yes, confirm and deduct stock" }).click();

  await expect(page.getByText(/^Confirmed: its ingredients were deducted/)).toBeVisible();
  // 1,200 g × Rs. 0.80 + Rs. 225 oven = Rs. 1,185.00; / 24 = Rs. 49.375 → Rs. 49.38.
  await expect(figure(page, "Total cost")).toHaveText("Rs. 1,185.00");
  await expect(figure(page, "Cost per cookie")).toHaveText("Rs. 49.38");
  await expect(
    page.getByRole("link", { name: `${flourName}: stock ledger` }).filter({ visible: true }),
  ).toBeVisible();
  expect(await stockQty(flourId)).toBe("3800.0");
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  // Reverse: a reason is required.
  const reverse = page.getByRole("button", { name: "Reverse session" });
  await waitForHydration(reverse);
  await reverse.click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Reverse this session?" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Yes, reverse and return stock" }).click();
  await expect(page.getByText("Enter the reason for reversing")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Reason" })).toBeFocused();
  await expectNoAxeViolations(page, testInfo);
  await page.getByRole("textbox", { name: "Reason" }).fill("Weighed the wrong tray");
  await page.getByRole("button", { name: "Yes, reverse and return stock" }).click();
  await expect(page.getByText(/^Reversed: its stock was returned/)).toBeVisible();
  await expect(page.getByText("Weighed the wrong tray")).toBeVisible();
  expect(await stockQty(flourId)).toBe("5000.0");

  // Re-record it as a new draft.
  await page.getByRole("button", { name: "Duplicate as new draft" }).click();
  await expect(page).toHaveURL(/\/baking\/[0-9a-f-]{36}\/edit$/);
  await expect(page.getByRole("heading", { level: 1, name: "Edit draft" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Cookies produced" })).toHaveValue("24");
  await gotoReady(page, `/baking/${sessionId}`);
  await expect(page.getByRole("link", { name: "a new session" })).toBeVisible();
});
