// QA M6 (independent): calculator UI edge cases against ARCH §7.4–§7.6 and §9. Long unbroken
// names at 4 widths (overflow + axe) on every calculator page, malformed URLs, the "Copy as text"
// fallback, keyboard-only use, A4 printing, and live vs saved money agreeing to the cent.
// The oven rate is a shared setting changed by settings.spec.ts, so no oven cost is hard-coded.
import { randomUUID } from "node:crypto";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { createTestPrisma } from "../helpers/db";
import { SHARED_ADMIN } from "./fixtures/admins";
import { expectNoAxeViolations, gotoReady, waitForHydration } from "./helpers";

test.describe.configure({ timeout: 120_000 });

type SeedLine = {
  name: string;
  baseUnit: "G" | "PIECE";
  gramsPerUnit: string;
  qty: string;
  pack: string;
  price: string;
};

/** A cookie type with one version; every ingredient priced from a pack (no stock). */
async function seedRecipe(recipeName: string, lines: SeedLine[]) {
  const prisma = createTestPrisma();
  try {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: SHARED_ADMIN.email } });
    const created: { id: string; name: string }[] = [];
    for (const line of lines) {
      const row = await prisma.ingredient.create({
        data: {
          name: line.name,
          nameKey: line.name.toLowerCase(),
          category: "OTHER",
          baseUnit: line.baseUnit,
          gramsPerUnit: line.gramsPerUnit,
          createdById: admin.id,
        },
      });
      await prisma.purchaseOption.create({
        data: {
          ingredientId: row.id,
          packSize: line.pack,
          latestPrice: line.price,
          latestPriceAt: new Date(),
          createdById: admin.id,
        },
      });
      created.push({ id: row.id, name: line.name });
    }
    const estimated = lines.reduce((sum, l) => sum + Number(l.qty) * Number(l.gramsPerUnit), 0);
    const recipe = await prisma.recipe.create({
      data: { name: recipeName, nameKey: recipeName.toLowerCase(), createdById: admin.id },
    });
    const version = await prisma.recipeVersion.create({
      data: {
        recipeId: recipe.id,
        versionNumber: 1,
        standardCookieWeightG: "50",
        expectedYield: 12,
        estimatedDoughG: String(estimated),
        idempotencyKey: randomUUID(),
        createdById: admin.id,
        lines: {
          create: created.map((ingredient, index) => ({
            ingredientId: ingredient.id,
            qty: lines[index]?.qty ?? "0",
            sortOrder: index,
          })),
        },
      },
    });
    await prisma.recipe.update({
      where: { id: recipe.id },
      data: { currentVersionId: version.id },
    });
    return { recipeId: recipe.id, versionId: version.id, ingredients: created };
  } finally {
    await prisma.$disconnect();
  }
}

const suffix = () => randomUUID().slice(0, 6);

/** Plan example: 550 g flour (Rs. 300 / 1000 g) + 1 egg (Rs. 60) = 600 g. */
function planExample(tag: string): SeedLine[] {
  return [
    {
      name: `Flour ${tag}`,
      baseUnit: "G",
      gramsPerUnit: "1",
      qty: "550",
      pack: "1000",
      price: "300",
    },
    {
      name: `Eggs ${tag}`,
      baseUnit: "PIECE",
      gramsPerUnit: "50",
      qty: "1",
      pack: "1",
      price: "60",
    },
  ];
}

const figure = (page: Page, label: string) =>
  page.getByRole("term").filter({ hasText: label }).locator("xpath=following-sibling::dd[1]");

/** Elements whose right edge passes the viewport, so a failure names the culprit. */
async function wideElements(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("main *")]
      .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
      // Content scrolling inside its own container is allowed (ARCH §7.4).
      .filter((el) => {
        for (let up = el.parentElement; up; up = up.parentElement) {
          if (getComputedStyle(up).overflowX !== "visible") return false;
        }
        return true;
      })
      .filter(
        (el) =>
          !el.parentElement ||
          el.parentElement.getBoundingClientRect().right <= window.innerWidth + 1,
      )
      .slice(0, 5)
      .map(
        (el) =>
          `${el.tagName.toLowerCase()}#${el.id}.${el.className} (${Math.round(el.getBoundingClientRect().width)} px)`,
      ),
  );
}

async function check(page: Page, testInfo: TestInfo) {
  // Soft, so one failing page doesn't hide the others.
  expect
    .soft(await wideElements(page), `elements wider than the viewport on ${page.url()}`)
    .toEqual([]);
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect
    .soft(scrollWidth, `page is wider than the viewport on ${page.url()}`)
    .toBeLessThanOrEqual(innerWidth);
  await expectNoAxeViolations(page, testInfo);
}

test("long unbroken names never widen any calculator page", async ({ page }, testInfo) => {
  const tag = suffix();
  // 90 characters with no space: the worst case for wrapping.
  const typeName =
    `Supercalifragilisticchocolatechunkmacadamiaoatmealraisinpeanutbuttercookie${tag}`.padEnd(
      90,
      "x",
    );
  const ingredientName =
    `Belgiandarkchocolatecallets70percentcacaofromthewholesalersupplier${tag}`.padEnd(90, "y");
  const calcName =
    `Saturdaymarketorderforthewholeneighbourhoodandthefamilyreunionparty${tag}`.padEnd(100, "z");
  const { recipeId } = await seedRecipe(typeName, [
    ...planExample(tag),
    {
      name: ingredientName,
      baseUnit: "G",
      gramsPerUnit: "1",
      qty: "50",
      pack: "1000",
      price: "4500",
    },
  ]);

  await gotoReady(page, `/calculator?type=${recipeId}`);
  await expect(
    page.getByRole("heading", { level: 2, name: `${typeName}, version 1` }),
  ).toBeVisible();
  await check(page, testInfo);

  const save = page.getByRole("form", { name: "Save calculation" });
  const nameField = save.getByRole("textbox", { name: /^Name/ });
  await waitForHydration(nameField);
  await nameField.fill(calcName);
  await save.getByRole("button", { name: "Save calculation" }).click();
  await save.getByRole("link", { name: "View it" }).click({ timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 1, name: calcName })).toBeVisible();
  await check(page, testInfo);

  await page.getByRole("link", { name: "Print or share" }).click();
  await expect(page.getByRole("heading", { level: 1, name: calcName })).toBeVisible();
  await check(page, testInfo);
  await page.getByRole("link", { name: "Show costs" }).click();
  await expect(page.getByRole("columnheader", { name: "Cost" })).toBeVisible();
  await check(page, testInfo);

  await gotoReady(page, "/calculator/saved");
  await expect(page.getByRole("link", { name: calcName }).filter({ visible: true })).toBeVisible();
  await check(page, testInfo);

  await gotoReady(page, `/calculator/print?type=${recipeId}&cookies=12&weight=70&costs=1`);
  await expect(page.getByRole("heading", { level: 1, name: typeName })).toBeVisible();
  await check(page, testInfo);
});

test("malformed URLs fall back or 404, never 500", async ({ page }) => {
  const tag = suffix();
  const name = `QA6 URL ${tag}`;
  const { recipeId, versionId } = await seedRecipe(name, planExample(tag));

  // The calculator falls back to defaults for junk.
  for (const query of [
    "type=not-a-uuid&version=x&cookies=1e5&weight=NaN",
    "type[]=1&type[]=2",
    `type=${randomUUID()}`,
    `type=${recipeId}&version=${randomUUID()}&cookies=${"9".repeat(30)}`,
  ]) {
    const response = await page.goto(`/calculator?${query}`);
    expect(response?.status(), query).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Calculator" })).toBeVisible();
  }

  // Bad inputs from the URL show field errors, not results.
  await gotoReady(
    page,
    `/calculator?type=${recipeId}&version=${versionId}&cookies=1e5&weight=-5&oven=abc`,
  );
  await expect(page.getByRole("textbox", { name: "Cookies planned" })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(page.getByRole("textbox", { name: /^Raw weight per cookie/ })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(
    page.getByText("Enter the number of cookies and the weight per cookie"),
  ).toBeVisible();

  // Malformed ids get a real 404 from proxy.ts (route-ids).
  for (const path of ["/calculator/not-a-uuid", "/calculator/not-a-uuid/print?costs=1"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
  }
  // Everything else the sheets and saved views can't show is the branded (soft, D-35) 404.
  for (const path of [
    "/calculator/print",
    "/calculator/print?type=not-a-uuid&cookies=12&weight=70",
    `/calculator/print?type=${recipeId}&cookies=0&weight=70`,
    `/calculator/print?type=${recipeId}&cookies=12&weight=1e2`,
    `/calculator/print?type=${recipeId}&cookies=12&weight=70&oven=-1`,
    `/calculator/${randomUUID()}`,
    `/calculator/${randomUUID()}/print`,
  ]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBeLessThan(500);
    await expect(
      page.getByRole("heading", { level: 1, name: "Page not found" }),
      path,
    ).toBeVisible();
  }
});

test("switching cookie type starts from the new type's defaults", async ({ page }) => {
  const tagA = suffix();
  const tagB = suffix();
  const a = `QA6 Switch A ${tagA}`;
  const b = `QA6 Switch B ${tagB}`;
  const { recipeId } = await seedRecipe(a, planExample(tagA));
  await seedRecipe(b, planExample(tagB));

  await gotoReady(page, `/calculator?type=${recipeId}`);
  const weight = page.getByRole("textbox", { name: /^Raw weight per cookie/ });
  await waitForHydration(weight);
  await weight.fill("70");
  await expect(figure(page, "Total dough")).toHaveText("840.0 g");
  const type = page.getByRole("combobox", { name: "Cookie type" });
  await type.selectOption({ label: b });
  await expect(page.getByRole("heading", { level: 2, name: `${b}, version 1` })).toBeVisible();
  await expect(weight).toHaveValue("50");
  await expect(figure(page, "Total dough")).toHaveText("600.0 g");
});

test("keyboard only: choose, type and read the G-02 result", async ({ page }) => {
  const tag = suffix();
  const name = `QA6 Keys ${tag}`;
  await seedRecipe(name, planExample(tag));
  await gotoReady(page, "/calculator");
  const type = page.getByRole("combobox", { name: "Cookie type" });
  await waitForHydration(type);
  await type.focus();
  await type.selectOption({ label: name }); // a native select: arrow keys pick options
  await expect(page.getByRole("heading", { level: 2, name: `${name}, version 1` })).toBeVisible();
  const cookies = page.getByRole("textbox", { name: "Cookies planned" });
  await waitForHydration(cookies);
  await cookies.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("textbox", { name: /^Raw weight per cookie/ })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("70");
  await expect(figure(page, "Total dough")).toHaveText("840.0 g");
  await expect(figure(page, "Factor")).toHaveText("1.4000");
  await expect(figure(page, "Ingredient cost")).toHaveText("Rs. 351.00");
  // The results region is polite, so screen readers hear the change without being interrupted.
  await expect(page.locator("[aria-live='polite']").filter({ hasText: "Total dough" })).toHaveCount(
    1,
  );
});

test("Copy as text when the browser has no Web Share", async ({ page, context }) => {
  const tag = suffix();
  const name = `QA6 Copy ${tag}`;
  const { recipeId } = await seedRecipe(name, planExample(tag));
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    // @ts-expect-error: simulate a browser without the Web Share API
    delete Navigator.prototype.share;
  });
  await gotoReady(page, `/calculator/print?type=${recipeId}&cookies=12&weight=70`);
  const copy = page.getByRole("button", { name: "Copy as text" });
  await waitForHydration(copy);
  await copy.click();
  await expect(
    page.getByRole("status").filter({ hasText: "Copied the sheet as text." }),
  ).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain(`HARU Cookies: ${name}`);
  expect(text).toContain("12 cookies × 70.0 g = 840.0 g dough");
  expect(text).toContain(`Eggs ${tag}: 1.4 pcs (use 2 pcs)`);
  // Costs are off by default when sharing (ARCH §7.6).
  expect(text).not.toContain("Rs.");
});

test("the sheet prints on one A4 page", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "page.pdf needs Chromium");
  const tag = suffix();
  const name = `QA6 A4 ${tag}`;
  // A full recipe: 14 lines.
  const lines: SeedLine[] = Array.from({ length: 14 }, (_, i) => ({
    name: `Ingredient ${i + 1} ${tag}`,
    baseUnit: i === 0 ? "PIECE" : "G",
    gramsPerUnit: i === 0 ? "50" : "1",
    qty: i === 0 ? "2" : "40",
    pack: "1000",
    price: "1000",
  }));
  const { recipeId } = await seedRecipe(name, lines);
  await gotoReady(page, `/calculator/print?type=${recipeId}&cookies=24&weight=55&costs=1`);
  await page.emulateMedia({ media: "print" });
  const pdf = await page.pdf({ format: "A4", preferCSSPageSize: true });
  const pages = pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? [];
  expect(pages.length).toBe(1);
});

test("live preview and the saved view show the same money (half-cent cost)", async ({ page }) => {
  // Hand: 1000.99 / 2000 = Rs. 0.500495 per g. 600 g recipe, 1 cookie × 10 g → 10 g →
  // Rs. 5.00495 → Rs. 5.00 (half-up at 2 dp).
  const tag = suffix();
  const name = `QA6 Cent ${tag}`;
  const { recipeId } = await seedRecipe(name, [
    {
      name: `Butter ${tag}`,
      baseUnit: "G",
      gramsPerUnit: "1",
      qty: "600",
      pack: "2000",
      price: "1000.99",
    },
  ]);
  await gotoReady(page, `/calculator?type=${recipeId}`);
  const cookies = page.getByRole("textbox", { name: "Cookies planned" });
  await waitForHydration(cookies);
  await cookies.fill("1");
  await page.getByRole("textbox", { name: /^Raw weight per cookie/ }).fill("10");
  await expect(figure(page, "Ingredient cost")).toHaveText("Rs. 5.00");
  const save = page.getByRole("form", { name: "Save calculation" });
  await save.getByRole("button", { name: "Save calculation" }).click();
  await save.getByRole("link", { name: "View it" }).click({ timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 1, name: `${name} calculation` })).toBeVisible();
  await expect(figure(page, "Ingredient cost")).toHaveText("Rs. 5.00");
  await expect(figure(page, "Cost per cookie")).toHaveText("Rs. 5.00");
});

test("a save the server can't store tells the admin, instead of doing nothing", async ({
  page,
}) => {
  // Hand: Rs. 30/g, 600 g recipe, 100,000 × 10,000 g → Rs. 30,000,000,000: valid inputs whose
  // cost doesn't fit decimal(14,4).
  const tag = suffix();
  const name = `QA6 Huge ${tag}`;
  const { recipeId } = await seedRecipe(name, [
    {
      name: `Saffron ${tag}`,
      baseUnit: "G",
      gramsPerUnit: "1",
      qty: "600",
      pack: "1000",
      price: "30000",
    },
  ]);
  await gotoReady(page, `/calculator?type=${recipeId}`);
  const cookies = page.getByRole("textbox", { name: "Cookies planned" });
  await waitForHydration(cookies);
  await cookies.fill("100000");
  await page.getByRole("textbox", { name: /^Raw weight per cookie/ }).fill("10000");
  await expect(figure(page, "Ingredient cost")).toHaveText("Rs. 30,000,000,000.00");
  const save = page.getByRole("form", { name: "Save calculation" });
  await save.getByRole("button", { name: "Save calculation" }).click();
  // Either it saves, or the admin sees why not.
  await expect(save.getByRole("status").or(save.getByRole("alert"))).toBeVisible({
    timeout: 15_000,
  });
});
