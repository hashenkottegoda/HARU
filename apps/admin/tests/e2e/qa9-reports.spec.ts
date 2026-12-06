// Independent QA for M9 + M10 (2026-10-19): hostile report URLs, and reversed sessions on the
// cost-per-cookie report. Other specs write the same database in parallel, so assertions are
// scoped to rows this spec seeds (or to page structure only).
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createTestPrisma } from "../helpers/db";
import { SHARED_ADMIN } from "./fixtures/admins";
import { expectNoHorizontalOverflow, gotoReady, viewportWidth } from "./helpers";

test.describe.configure({ timeout: 120_000 });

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

// Bad days, impossible days, repeated params (arrays), extreme years, injection-looking text and
// very long values. Every one must render the report (all time or the valid part), never a 500.
const HOSTILE_RANGES = [
  "from=abc&to=2026-13-45",
  "from=2026-02-30&to=2026-10-01'--",
  "from=2026-10-01&from=2026-10-02&to=2026-10-03&to=x",
  "from=0100-01-01&to=9999-12-31",
  "from=2099-12-31&to=2000-01-01",
  "from%5B%5D=2026-10-01&to%5Bx%5D=1",
  "from=1e5&to=NaN",
  `from=${"9".repeat(4000)}`,
  "from=%00&to=2026-10-01%00",
];

const HOSTILE_INGREDIENTS = [
  "ingredient=not-a-uuid",
  "ingredient=..%2F..%2Fetc%2Fpasswd",
  "ingredient=00000000-0000-0000-0000-000000000000",
  `ingredient=${randomUUID()}`,
  `ingredient=${randomUUID()}&ingredient=${randomUUID()}`,
  "ingredient='%20OR%201%3D1--",
  "ingredient=%00",
];

test("report pages survive hostile from, to and ingredient params", async ({ page }) => {
  test.skip(![360, 1280, 1920].includes(viewportWidth(page)), "reports: 360, 1280 and 1920");
  const targets = [
    ...REPORT_SLUGS.flatMap((slug) => HOSTILE_RANGES.map((query) => `/reports/${slug}?${query}`)),
    ...HOSTILE_INGREDIENTS.map((query) => `/reports/price-history?${query}&from=2026-10-01`),
  ];
  for (const target of targets) {
    const response = await page.goto(target);
    expect(response?.status(), target).toBe(200);
    await expect(page.getByRole("heading", { level: 1 }), target).toBeVisible();
    await expect(page.getByRole("search", { name: "Filter the report" }), target).toBeVisible();
  }
  // A bad day is dropped (all time), so the filter shows nothing for it.
  await gotoReady(page, "/reports/production?from=abc&to=2026-13-45");
  await expect(page.getByLabel("Baked from")).toHaveValue("");
  await expect(page.getByLabel("Baked to")).toHaveValue("");
  await expectNoHorizontalOverflow(page);
});

/** A random far-off baking day, so a one-day range holds only this spec's sessions. */
function randomDay(): string {
  const year = 2000 + Math.floor(Math.random() * 90);
  const month = 1 + Math.floor(Math.random() * 12);
  const day = 1 + Math.floor(Math.random() * 28);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** A cookie type baked twice on `bakedOn` (24 × 50 g, Rs. 825 each): one confirmed, one reversed. */
async function seedConfirmedAndReversed(name: string, bakedOn: string) {
  const prisma = createTestPrisma();
  try {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: SHARED_ADMIN.email } });
    const flourName = `Flour ${name}`;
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
  } finally {
    await prisma.$disconnect();
  }
}

test("QA9 D3: the cost-per-cookie report lists the reversed session with a badge (M10 criterion)", async ({
  page,
}) => {
  test.skip(![360, 1280, 1920].includes(viewportWidth(page)), "reports: 360, 1280 and 1920");
  // M10: "Reversed sessions are excluded from totals but listed with a badge." The other
  // session reports do; report 2 only prints "1 reversed session is left out."
  const name = `QA9 ${randomUUID().slice(0, 6)}`;
  const day = randomDay();
  await seedConfirmedAndReversed(name, day);
  await gotoReady(page, `/reports/cookie-costs?from=${day}&to=${day}`);
  await expect(page.getByText(name).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("Reversed", { exact: true }).filter({ visible: true })).toHaveCount(
    1,
  );
});
