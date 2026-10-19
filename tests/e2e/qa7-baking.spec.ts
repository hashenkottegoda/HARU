// QA M7 (independent): baking drafts in the browser. Signed-out access to every new page,
// the form key after returning to /baking/new (D-36), editing a draft twice in a row, a stale
// edit and a stale cancel showing "reload" with nothing written, a cancelled draft's edit page,
// a duplicate version refused, archived types in the picker, and long names at every width with
// overflow + axe checks.
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createTestPrisma } from "../helpers/db";
import { SHARED_ADMIN } from "./fixtures/admins";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  gotoReady,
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

/** Cookie types made of one priced flour each (Rs. 0.80/g from a pack), current version 1. */
async function seedTypes(names: string[]) {
  return withPrisma(async (prisma) => {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: SHARED_ADMIN.email } });
    const flourName = `QA7 Flour ${randomUUID().slice(0, 6)}`;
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
    const ids: { recipeId: string; versionId: string }[] = [];
    for (const name of names) {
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
      ids.push({ recipeId: recipe.id, versionId: version.id });
    }
    return ids;
  });
}

const versionOption = (name: string) => `${name} · v1 (current)`;

/** Fills a new or edited draft with one cookie type and saves it; returns the session id. */
async function fillAndSave(page: Page, name: string, ovenMinutes: string) {
  const hours = page.getByRole("textbox", { name: "Oven time: hours" });
  await waitForHydration(hours);
  await hours.fill("0");
  await page.getByRole("textbox", { name: /^Oven time: minutes/ }).fill(ovenMinutes);
  const type = page.getByRole("combobox", { name: "Cookie type and version" }).first();
  await type.selectOption({ label: versionOption(name) });
  await expect(page.getByRole("textbox", { name: "Cookies produced" }).first()).toHaveValue("12");
  await page.getByRole("button", { name: "Save draft" }).click();
  // A save writes to the database; under the 4-width load it can take longer than 5 s (C3).
  await expect(page).toHaveURL(/\/baking\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  return page.url().split("/").pop() ?? "";
}

const figure = (page: Page, label: string) =>
  page
    .getByRole("main")
    .locator("dl")
    .first()
    .getByRole("term")
    .filter({ hasText: new RegExp(`^${label}$`) })
    .locator("xpath=following-sibling::dd[1]");

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("every baking page sends a signed-out visitor to the login page", async ({ page }) => {
    const id = randomUUID();
    for (const path of ["/baking", "/baking/new", `/baking/${id}`, `/baking/${id}/edit`]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/login/);
      await expect(page.getByText(/Rs\. /)).toHaveCount(0);
    }
  });
});

test("returning to /baking/new gives a fresh form key: a second save records a second draft (D-36)", async ({
  page,
}) => {
  const name = `QA7 Return ${randomUUID().slice(0, 6)}`;
  await seedTypes([name]);
  await gotoReady(page, "/baking");
  const newLink = page.getByRole("link", { name: "New session" });
  await waitForHydration(newLink);
  await newLink.click();
  const first = await fillAndSave(page, name, "10");

  // Client-side navigation back to the list and to the same, still-mounted editor.
  const back = page.getByRole("link", { name: "Baking", exact: true }).first();
  await waitForHydration(back);
  await back.click();
  await expect(page).toHaveURL(/\/baking$/);
  const again = page.getByRole("link", { name: "New session" });
  await waitForHydration(again);
  await again.click();
  await expect(page.getByRole("heading", { level: 1, name: "New baking session" })).toBeVisible();
  // The editor is blank again, not the submitted form.
  await expect(page.getByRole("button", { name: "Save draft" })).toBeEnabled();
  await expect(page.getByRole("textbox", { name: /^Oven time: minutes/ })).toHaveValue("");
  const second = await fillAndSave(page, name, "20");
  expect(second).not.toBe(first);
  // No form error (Next's route announcer also has role=alert, so look for the message).
  await expect(page.getByText(/already used|Reload the page/)).toHaveCount(0);

  const sessions = await withPrisma((prisma) =>
    prisma.bakingSession.findMany({
      where: { id: { in: [first, second] } },
      select: { ovenMinutes: true, idempotencyKey: true },
    }),
  );
  expect(sessions.map((s) => s.ovenMinutes).sort((a, b) => a - b)).toEqual([10, 20]);
  expect(new Set(sessions.map((s) => s.idempotencyKey)).size).toBe(2);
});

test("a draft can be edited twice in a row without a false stale error", async ({ page }) => {
  const name = `QA7 Twice ${randomUUID().slice(0, 6)}`;
  await seedTypes([name]);
  await gotoReady(page, "/baking/new");
  const id = await fillAndSave(page, name, "10");
  for (const minutes of ["20", "30"]) {
    const edit = page.getByRole("link", { name: "Edit draft" });
    await waitForHydration(edit);
    await edit.click();
    await expect(page.getByRole("heading", { level: 1, name: "Edit draft" })).toBeVisible();
    const field = page.getByRole("textbox", { name: /^Oven time: minutes/ });
    await waitForHydration(field);
    await field.fill(minutes);
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page).toHaveURL(new RegExp(`/baking/${id}$`));
    await expect(figure(page, "Oven time")).toHaveText(`${minutes} min`);
  }
  const saved = await withPrisma((prisma) =>
    prisma.bakingSession.findUniqueOrThrow({ where: { id } }),
  );
  expect(saved).toMatchObject({ ovenMinutes: 30, lockVersion: 2 });
});

test("a stale edit and a stale cancel tell the admin to reload and change nothing", async ({
  page,
}, testInfo) => {
  const name = `QA7 Stale ${randomUUID().slice(0, 6)}`;
  await seedTypes([name]);
  await gotoReady(page, "/baking/new");
  const id = await fillAndSave(page, name, "10");

  await gotoReady(page, `/baking/${id}/edit`);
  const field = page.getByRole("textbox", { name: /^Oven time: minutes/ });
  await waitForHydration(field);
  // Someone else saves the draft meanwhile (another tab).
  await withPrisma((prisma) =>
    prisma.bakingSession.update({ where: { id }, data: { lockVersion: { increment: 1 } } }),
  );
  await field.fill("45");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /reload/i })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/baking/${id}/edit$`));
  await expectNoAxeViolations(page, testInfo);
  await expectNoHorizontalOverflow(page);

  // A stale cancel from the view.
  await gotoReady(page, `/baking/${id}`);
  const cancel = page.getByRole("button", { name: "Cancel draft" });
  await waitForHydration(cancel);
  await withPrisma((prisma) =>
    prisma.bakingSession.update({ where: { id }, data: { lockVersion: { increment: 1 } } }),
  );
  await cancel.click();
  await page.getByRole("button", { name: "Yes, cancel draft" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /reload/i })).toBeVisible();

  const saved = await withPrisma((prisma) =>
    prisma.bakingSession.findUniqueOrThrow({ where: { id } }),
  );
  expect(saved).toMatchObject({ status: "DRAFT", ovenMinutes: 10, lockVersion: 2 });
});

test("a cancelled draft's edit page opens the read-only view", async ({ page }) => {
  const name = `QA7 Cancelled ${randomUUID().slice(0, 6)}`;
  await seedTypes([name]);
  await gotoReady(page, "/baking/new");
  const id = await fillAndSave(page, name, "10");
  const cancel = page.getByRole("button", { name: "Cancel draft" });
  await waitForHydration(cancel);
  await cancel.click();
  await page.getByRole("button", { name: "Yes, cancel draft" }).click();
  await expect(page.getByText("Cancelled: kept for the record. It used no stock.")).toBeVisible();
  await gotoReady(page, `/baking/${id}/edit`);
  await expect(page).toHaveURL(new RegExp(`/baking/${id}$`));
  await expect(page.getByRole("link", { name: "Edit draft" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save draft" })).toHaveCount(0);
});

test("the same version twice is refused; archived types appear only in a draft that has them", async ({
  page,
}, testInfo) => {
  const suffix = randomUUID().slice(0, 6);
  const keep = `QA7 Keep ${suffix}`;
  const gone = `QA7 Gone ${suffix}`;
  const [, goneIds] = await seedTypes([keep, gone]);
  await gotoReady(page, "/baking/new");
  const hours = page.getByRole("textbox", { name: "Oven time: hours" });
  await waitForHydration(hours);
  await hours.fill("0");
  await page.getByRole("textbox", { name: /^Oven time: minutes/ }).fill("30");
  const types = page.getByRole("combobox", { name: "Cookie type and version" });
  await types.first().selectOption({ label: versionOption(gone) });
  await page.getByRole("button", { name: "Add a cookie type" }).click();
  await types.nth(1).selectOption({ label: versionOption(gone) });
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("link", { name: /already in the session/ })).toBeVisible();
  await expectNoAxeViolations(page, testInfo);
  await types.nth(1).selectOption({ label: versionOption(keep) });
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/baking\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").pop() ?? "";

  // Archive "Gone": new drafts don't offer it, this draft keeps it, marked archived.
  await withPrisma((prisma) =>
    prisma.recipe.update({
      where: { id: goneIds?.recipeId ?? "" },
      data: { archivedAt: new Date() },
    }),
  );
  await gotoReady(page, "/baking/new");
  const picker = page.getByRole("combobox", { name: "Cookie type and version" });
  await waitForHydration(picker);
  await expect(picker.locator("option", { hasText: gone })).toHaveCount(0);
  await expect(picker.locator("option", { hasText: keep })).toHaveCount(1);

  await gotoReady(page, `/baking/${id}/edit`);
  const editTypes = page.getByRole("combobox", { name: "Cookie type and version" });
  await waitForHydration(editTypes.first());
  await expect(editTypes.first().locator("option:checked")).toHaveText(/Gone .*\(archived\)/);
  // The other item's picker doesn't offer the archived type.
  await expect(editTypes.nth(1).locator("option", { hasText: gone })).toHaveCount(0);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(new RegExp(`/baking/${id}$`));
});

test("long cookie type names and many items never overflow the new pages", async ({
  page,
}, testInfo) => {
  const suffix = randomUUID().slice(0, 6);
  const long = `QA7${"Chocolatechipwalnut".repeat(4)}${suffix}`;
  const names = [long, `QA7 Second ${suffix}`, `QA7 Third ${suffix}`];
  await seedTypes(names);
  await gotoReady(page, "/baking/new");
  const hours = page.getByRole("textbox", { name: "Oven time: hours" });
  await waitForHydration(hours);
  await hours.fill("2");
  await page.getByRole("textbox", { name: /^Oven time: minutes/ }).fill("5");
  const types = page.getByRole("combobox", { name: "Cookie type and version" });
  for (const [index, name] of names.entries()) {
    if (index > 0) await page.getByRole("button", { name: "Add a cookie type" }).click();
    await types.nth(index).selectOption({ label: versionOption(name) });
  }
  await page
    .getByRole("textbox", { name: "Notes" })
    .fill("Second tray on the middle shelf. ".repeat(12));
  // The estimate shows all three with the session total.
  await expect(
    page.getByRole("region", { name: "Estimate" }).getByText(/Rs\. /).first(),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/baking\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").pop() ?? "";
  // 3 × 600 g × Rs. 0.80 = Rs. 1,440.00 of ingredients.
  await expect(figure(page, "Cookies produced")).toHaveText("36");
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  await gotoReady(page, `/baking/${id}/edit`);
  await waitForHydration(page.getByRole("button", { name: "Save draft" }));
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  await gotoReady(page, "/baking");
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
});

test("DEFECT QA7-4: a long unbroken word (e.g. a pasted link) in Notes doesn't widen the editor", async ({
  page,
}) => {
  const name = `QA7 Link ${randomUUID().slice(0, 6)}`;
  await seedTypes([name]);
  await gotoReady(page, "/baking/new");
  await waitForHydration(page.getByRole("textbox", { name: "Oven time: hours" }));
  await page
    .getByRole("textbox", { name: "Notes" })
    .fill(`https://example.com/photo?id=${"Ab3xYz9Q".repeat(40)}`);
  await expectNoHorizontalOverflow(page);
  // The saved note wraps on the read-only view.
  const id = await fillAndSave(page, name, "10");
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  await expectNoHorizontalOverflow(page);
});
