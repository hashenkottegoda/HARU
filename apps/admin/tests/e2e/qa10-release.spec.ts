// QA10 (M11 / checkpoint C3, independent): the plan §12 first-release success criteria in ONE
// journey through the UI: record ingredient purchases, check stock, create recipes (cookie
// types), calculate a scaled recipe, record a multi-cookie-type baking session and confirm it,
// and see the estimated (and actual) production cost per cookie, on a phone (360) and a desktop
// (1920). Only the oven rate is pinned in the database first (baseline, not a criterion).
// Plus hostile uploads for the new cookie type image input through the real server (body limit).
//
// Expected numbers, by hand (oven Rs. 150/h):
//   Flour (g): 2 × 1 kg at Rs. 400 → 2,000 g, WAC Rs. 0.40/g.  Eggs (pcs, 50 g): 1 × 10 at Rs. 600 → Rs. 60/pc.
//   A = 300 g flour + 2 eggs → dough 400 g, Rs. 120 + 120 = Rs. 240, per 50 g cookie 240 × 50 / 400 = Rs. 30.00.
//   B = 450 g flour + 1 egg  → dough 500 g, Rs. 180 + 60 = Rs. 240, per cookie 240 × 50 / 500 = Rs. 24.00.
//   Calculator A, 14 × 50 g = 700 g, factor 1.75: flour 525 g (Rs. 210), eggs 3.5 → costed 4 (Rs. 240)
//     → Rs. 450.00, per cookie 450 / 14 = 32.142… → Rs. 32.14.
//   Session, 1 h: A 12 × 50 g (factor 1.5: 450 g + 3 eggs = Rs. 360), B 10 × 50 g, 1 wasted
//     (450 g + 1 egg = Rs. 240). Ingredients Rs. 600, oven Rs. 150 split 600 : 500 →
//     81.8182 / 68.1818 (Rs. 81.82 / Rs. 68.18). Total Rs. 750, 22 produced, 21 saleable:
//     Rs. 34.0909 → Rs. 34.09 per cookie (Rs. 35.71 per saleable). A per cookie 441.8182 / 12 =
//     Rs. 36.82, B 308.1818 / 10 = Rs. 30.82. Stock after: flour 1,100 g (1.1 kg), eggs 6 pcs.
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createTestPrisma } from "../helpers/db";
import {
  expectNoAxeViolations,
  expectNoHorizontalOverflow,
  gotoReady,
  isPhone,
  viewportWidth,
  waitForHydration,
} from "./helpers";

test.describe.configure({ timeout: 240_000 });
const AFTER_SAVE = { timeout: 20_000 };

async function fill(field: Locator, value: string) {
  await waitForHydration(field);
  await field.fill(value);
  await expect(field).toHaveValue(value);
}

const stat = (page: Page, label: string) =>
  page
    .locator("dl > div")
    .filter({ visible: true })
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator("dd")
    .first();

const term = (scope: Page | Locator, label: string) =>
  scope
    .getByRole("term")
    .filter({ hasText: new RegExp(`^${label}$`) })
    .filter({ visible: true })
    .first()
    .locator("xpath=following-sibling::dd[1]");

async function pinOvenRate() {
  const prisma = createTestPrisma();
  try {
    await prisma.setting.upsert({
      where: { key: "oven_rate_lkr_per_hour" },
      update: { value: "150.0000" },
      create: { key: "oven_rate_lkr_per_hour", value: "150.0000" },
    });
  } finally {
    await prisma.$disconnect();
  }
}

async function addIngredient(page: Page, name: string, pieces = false): Promise<string> {
  await gotoReady(page, "/inventory/new");
  await fill(page.getByRole("textbox", { name: "Name", exact: true }), name);
  if (pieces) {
    await page.getByRole("combobox", { name: "Base unit" }).selectOption({ label: "Pieces" });
    await fill(page.getByRole("textbox", { name: /^Grams per/ }), "50");
  }
  await page.getByRole("button", { name: "Add ingredient" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible(AFTER_SAVE);
  return new URL(page.url()).pathname.split("/").at(-1) ?? "";
}

async function recordPurchase(
  page: Page,
  ingredientId: string,
  p: { size: string; unit?: string; price: string; packs: string },
) {
  await gotoReady(page, `/inventory/purchases/new?ingredient=${ingredientId}`);
  await fill(page.getByRole("textbox", { name: "Size of one pack" }), p.size);
  if (p.unit)
    await page
      .getByRole("combobox", { name: "New pack size unit" })
      .selectOption({ label: p.unit });
  await fill(page.getByRole("textbox", { name: "Number of packs" }), p.packs);
  await fill(page.getByRole("textbox", { name: "Price per pack (Rs.)", exact: true }), p.price);
  await page.getByRole("button", { name: "Save purchase" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Purchase recorded." })).toBeVisible(
    AFTER_SAVE,
  );
}

async function addLine(page: Page, name: string, qty: string) {
  await fill(page.getByRole("searchbox", { name: "Search ingredients" }), name);
  await expect(page.getByRole("combobox", { name: "Ingredient to add" })).toHaveValue(/.+/);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const qtyField = page.getByRole("textbox", { name: `Quantity of ${name}` });
  await expect(qtyField).toBeFocused();
  await fill(qtyField, qty);
}

async function createCookieType(
  page: Page,
  name: string,
  lines: [string, string][],
  expect_: { dough: string; yieldCount: string; cost: string; perCookie: string },
) {
  await gotoReady(page, "/recipes");
  await page.getByRole("link", { name: "New cookie type" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "New cookie type" })).toBeVisible();
  await fill(page.getByRole("textbox", { name: "Name" }), name);
  for (const [ingredient, qty] of lines) await addLine(page, ingredient, qty);
  await fill(page.getByRole("textbox", { name: /^Cookie weight/ }), "50");
  await expect(page.getByRole("textbox", { name: /^Expected yield/ })).toHaveValue(
    expect_.yieldCount,
  );
  const panel = page.getByRole("region", { name: "Estimate" });
  await expect(panel.getByText(expect_.dough).first()).toBeVisible();
  await expect(panel.getByText(expect_.cost).first()).toBeVisible();
  await expect(panel.getByText(expect_.perCookie).first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "Create cookie type" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible(AFTER_SAVE);
  await expect(page.getByRole("status")).toHaveText("Recipe saved as version 1.");
}

test("plan §12: purchases → stock → recipes → calculator → multi-type session → cost per cookie", async ({
  page,
}, testInfo) => {
  test.skip(
    ![360, 1920].includes(viewportWidth(page)),
    "release journey: phone 360 and desktop 1920",
  );
  await pinOvenRate();
  const suffix = randomUUID().slice(0, 6);
  const flour = `QA10 Flour ${suffix}`;
  const eggs = `QA10 Eggs ${suffix}`;
  const typeA = `QA10 Choc ${suffix}`;
  const typeB = `QA10 Oat ${suffix}`;

  // 1. Record ingredient purchases.
  const flourId = await addIngredient(page, flour);
  const eggsId = await addIngredient(page, eggs, true);
  await recordPurchase(page, flourId, { size: "1", unit: "kg", price: "400", packs: "2" });
  await expect(stat(page, "In stock")).toHaveText("2 kg");
  await expect(stat(page, "Average cost")).toHaveText("Rs. 400.00 / kg");
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
  await recordPurchase(page, eggsId, { size: "10", price: "600", packs: "1" });
  await expect(stat(page, "In stock")).toHaveText("10 pcs");
  await expect(stat(page, "Average cost")).toHaveText("Rs. 60.00 / pc");

  // 2. Check stock in the inventory list.
  await gotoReady(page, `/inventory?q=${encodeURIComponent(`QA10 Flour ${suffix}`)}`);
  const flourEntry = isPhone(page)
    ? page
        .getByRole("list", { name: "Ingredients" })
        .getByRole("listitem")
        .filter({ hasText: flour })
    : page.getByRole("table").getByRole("row").filter({ hasText: flour });
  await expect(flourEntry).toContainText("2 kg");
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  // 3. Create recipes (two cookie types).
  await createCookieType(
    page,
    typeA,
    [
      [flour, "300"],
      [eggs, "2"],
    ],
    { dough: "400.0 g", yieldCount: "8", cost: "Rs. 240.00", perCookie: "Rs. 30.00" },
  );
  await createCookieType(
    page,
    typeB,
    [
      [flour, "450"],
      [eggs, "1"],
    ],
    { dough: "500.0 g", yieldCount: "10", cost: "Rs. 240.00", perCookie: "Rs. 24.00" },
  );
  await gotoReady(page, "/recipes");
  await expect(
    page.getByRole("listitem").filter({ hasText: typeA }).getByText("Rs. 30.00"),
  ).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({ hasText: typeB }).getByText("Rs. 24.00"),
  ).toBeVisible();

  // 4. Calculate a scaled recipe (never touches stock).
  await gotoReady(page, "/calculator");
  const type = page.getByRole("combobox", { name: "Cookie type" });
  await waitForHydration(type);
  await type.selectOption({ label: typeA });
  await expect(page.getByRole("heading", { level: 2, name: `${typeA}, version 1` })).toBeVisible();
  await fill(page.getByRole("textbox", { name: "Cookies planned" }), "14");
  await expect(term(page, "Total dough")).toHaveText("700.0 g");
  await expect(term(page, "Factor")).toHaveText("1.7500");
  const eggRow = page.getByRole("row").filter({ hasText: eggs });
  const eggCard = page.getByRole("listitem").filter({ hasText: eggs });
  const egg = (await eggRow.isVisible()) ? eggRow : eggCard;
  await expect(egg.getByText("3.5 pcs")).toBeVisible();
  await expect(egg.getByText("costed as 4 pcs")).toBeVisible();
  await expect(term(page, "Ingredient cost")).toHaveText("Rs. 450.00");
  await expect(term(page, "Cost per cookie")).toHaveText("Rs. 32.14");
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
  await gotoReady(page, `/inventory/${flourId}`);
  await expect(stat(page, "In stock")).toHaveText("2 kg");

  // 5. Record a multi-cookie-type baking session.
  await gotoReady(page, "/baking");
  const newSession = page.getByRole("link", { name: "New session" });
  await waitForHydration(newSession);
  await newSession.click();
  await expect(page.getByRole("heading", { level: 1, name: "New baking session" })).toBeVisible();
  await expect(page.getByText(/Oven rate for this session: Rs\. 150\.00 per hour/)).toBeVisible();
  const hours = page.getByRole("textbox", { name: "Oven time: hours" });
  await waitForHydration(hours);
  await hours.fill("1");
  await page.getByRole("textbox", { name: /^Oven time: minutes/ }).fill("0");
  const types = page.getByRole("combobox", { name: "Cookie type and version" });
  await types.first().selectOption({ label: `${typeA} · v1 (current)` });
  const produced = page.getByRole("textbox", { name: "Cookies produced" });
  await expect(produced.first()).toHaveValue("8");
  await produced.first().fill("12");
  await page.getByRole("button", { name: "Add a cookie type" }).click();
  await expect(types.nth(1)).toBeFocused();
  await types.nth(1).selectOption({ label: `${typeB} · v1 (current)` });
  await expect(produced.nth(1)).toHaveValue("10");
  await page.getByRole("textbox", { name: "Of these, wasted" }).nth(1).fill("1");

  const estimate = page.getByRole("region", { name: "Estimate" });
  const est = (label: string) =>
    estimate
      .locator("dl")
      .first()
      .getByRole("term")
      .filter({ hasText: new RegExp(`^${label}$`) })
      .locator("xpath=following-sibling::dd[1]");
  await expect(est("Raw dough")).toHaveText("1,100.0 g");
  await expect(est("Saleable")).toHaveText("21");
  await expect(est("Ingredient cost")).toHaveText("Rs. 600.00");
  await expect(est("Oven cost")).toHaveText("Rs. 150.00");
  const entry = (label: string) =>
    page
      .getByRole("main")
      .locator("tr, li")
      .filter({ hasText: label })
      .filter({ has: page.getByText(/^Rs\. /) })
      .filter({ visible: true });
  await expect(entry(`${typeA} · v1`).getByText("Rs. 81.82").first()).toBeVisible();
  await expect(entry(`${typeB} · v1`).getByText("Rs. 68.18").first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/baking\/[0-9a-f-]{36}$/, AFTER_SAVE);
  await expect(page.getByRole("heading", { level: 1, name: /^Baking on / })).toBeVisible();

  // 6. The estimated production cost per cookie.
  await expect(term(page, "Cookies produced")).toHaveText("22");
  await expect(term(page, "Saleable")).toHaveText("21");
  await expect(term(page, "Total cost \\(est\\.\\)")).toHaveText("Rs. 750.00");
  await expect(term(page, "Cost per cookie \\(est\\.\\)")).toHaveText("Rs. 34.09");
  await expect(term(page, "Cost per saleable cookie \\(est\\.\\)")).toHaveText("Rs. 35.71");
  const item = (name: string) =>
    page
      .getByRole("main")
      .locator("tr, li")
      .filter({ hasText: `${name} · v1` })
      .filter({ visible: true });
  // A has no waste, so per cookie and per saleable cookie are both Rs. 36.82.
  await expect(item(typeA).getByText("Rs. 36.82")).toHaveCount(2);
  await expect(item(typeB).getByText("Rs. 30.82")).toBeVisible();
  // B per saleable cookie: 308.1818 / 9 = 34.2424 → Rs. 34.24.
  await expect(item(typeB).getByText("Rs. 34.24")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  // 7. Confirm: stock is deducted once, and the actual cost per cookie matches.
  const confirm = page.getByRole("button", { name: "Confirm session" });
  await waitForHydration(confirm);
  await confirm.click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Confirm this session?" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Yes, confirm and deduct stock" }).click();
  await expect(page.getByText(/^Confirmed: its ingredients were deducted/)).toBeVisible(AFTER_SAVE);
  await expect(term(page, "Total cost")).toHaveText("Rs. 750.00");
  await expect(term(page, "Cost per cookie")).toHaveText("Rs. 34.09");
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  await gotoReady(page, `/inventory/${flourId}`);
  await expect(stat(page, "In stock")).toHaveText("1.1 kg");
  await expect(stat(page, "Average cost")).toHaveText("Rs. 400.00 / kg");
  await gotoReady(page, `/inventory/${eggsId}`);
  await expect(stat(page, "In stock")).toHaveText("6 pcs");
  await expect(stat(page, "Average cost")).toHaveText("Rs. 60.00 / pc");
  await expectNoHorizontalOverflow(page);
});

// ---------------------------------------------------------------------------------------------
// Hostile uploads through the real server action (the 2,200 kB body limit and the server checks).

async function seedCookieType(name: string): Promise<string> {
  const prisma = createTestPrisma();
  try {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: "e2e-admin@haru.test" } });
    const recipe = await prisma.recipe.create({
      data: { name, nameKey: name.toLowerCase(), createdById: admin.id },
    });
    return recipe.id;
  } finally {
    await prisma.$disconnect();
  }
}

/** A valid JPEG padded with COM segments to exactly `total` bytes. */
async function jpegOfSize(total: number): Promise<Buffer> {
  const raw = Buffer.alloc(300 * 200 * 3);
  for (let i = 0; i < raw.length; i += 1) raw[i] = (i * 7919) % 251;
  const jpeg = await sharp(raw, { raw: { width: 300, height: 200, channels: 3 } })
    .jpeg()
    .toBuffer();
  let need = total - jpeg.length;
  const parts: Buffer[] = [];
  while (need > 0) {
    let size = Math.min(need, 65_537);
    if (need - size > 0 && need - size < 4) size = need - 4;
    const seg = Buffer.alloc(size, 0x20);
    seg[0] = 0xff;
    seg[1] = 0xfe;
    seg.writeUInt16BE(size - 2, 2);
    parts.push(seg);
    need -= size;
  }
  return Buffer.concat([jpeg.subarray(0, 2), ...parts, jpeg.subarray(2)]);
}

async function chooseAndUpload(
  page: Page,
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  const input = page.locator('input[type="file"][name="image"]');
  await waitForHydration(page.getByRole("button", { name: "Upload image" }));
  await input.setInputFiles(file);
  await page.getByRole("button", { name: "Upload image" }).click();
}

test("QA10 uploads: exactly 2 MB passes the server's body limit; a disguised GIF and 2 MB + 1 are refused", async ({
  page,
}, testInfo) => {
  test.skip(
    viewportWidth(page) !== 1920 && viewportWidth(page) !== 360,
    "upload checks at 360 and 1920",
  );
  const name = `QA10 Upload ${randomUUID().slice(0, 6)}`;
  const recipeId = await seedCookieType(name);
  await gotoReady(page, `/recipes/${recipeId}/edit`);

  // A GIF claiming to be a JPEG: the browser check passes, the server reads the bytes.
  await chooseAndUpload(page, {
    name: "cookie.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000;", "latin1"),
  });
  const field = page.locator('input[type="file"][name="image"]');
  await expect(field).toHaveAccessibleDescription(/Upload a JPG, PNG or WebP image/, AFTER_SAVE);
  await expectNoAxeViolations(page, testInfo);

  // One byte over: refused before upload, with the message on the field.
  await chooseAndUpload(page, {
    name: "big.jpg",
    mimeType: "image/jpeg",
    buffer: await jpegOfSize(2 * 1024 * 1024 + 1),
  });
  await expect(field).toHaveAccessibleDescription(/2 MB or smaller/);

  // Exactly 2 MB: accepted end to end (multipart overhead fits the 2,200 kB body limit).
  await chooseAndUpload(page, {
    name: "exact.jpg",
    mimeType: "image/jpeg",
    buffer: await jpegOfSize(2 * 1024 * 1024),
  });
  await expect(page.getByRole("status").filter({ hasText: "Image saved." })).toBeVisible(
    AFTER_SAVE,
  );
  const prisma = createTestPrisma();
  try {
    const row = await prisma.recipe.findUniqueOrThrow({ where: { id: recipeId } });
    expect(row.imagePath).toMatch(/^[0-9a-f-]{36}\.webp$/);
  } finally {
    await prisma.$disconnect();
  }
  const response = await page.request.get(`/api/cookie-types/${recipeId}/image`);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/webp");

  // D-43: shown on the cookie type page and the list, loaded through the signed-in route.
  const loaded = async () => {
    const img = page
      .locator(`img[src^="/api/cookie-types/${recipeId}/image"]`)
      .filter({ visible: true });
    await expect(img.first()).toBeVisible();
    await expect
      .poll(() => img.first().evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  };
  await gotoReady(page, `/recipes/${recipeId}`);
  await loaded();
  await gotoReady(page, "/recipes");
  await loaded();
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  // Signed out (no cookies): 401, no image bytes, whatever ?v says.
  const anonymous = await page.context().browser()?.newContext({ storageState: undefined });
  if (!anonymous) throw new Error("no browser");
  try {
    const signedOut = await anonymous.request.get(
      `http://127.0.0.1:3100/api/cookie-types/${recipeId}/image?v=x`,
      { maxRedirects: 0 },
    );
    expect(signedOut.status()).toBe(401);
    expect(signedOut.headers()["content-type"]).not.toMatch(/image/);
  } finally {
    await anonymous.close();
  }
  await expectNoHorizontalOverflow(page);
});

test("QA10 image route: hostile ids and methods", async ({ page }) => {
  test.skip(viewportWidth(page) !== 1920, "HTTP checks need one project");
  for (const id of ["..%2F..%2F.env", "%00", "x".repeat(3000), randomUUID()]) {
    const response = await page.request.get(`/api/cookie-types/${id}/image`);
    expect([400, 404], id.slice(0, 20)).toContain(response.status());
  }
  const post = await page.request.post(`/api/cookie-types/${randomUUID()}/image`, { data: "x" });
  expect(post.status()).toBe(405);
});

test("QA10 headers: the production policy matches ARCH §9 / D-48", async ({ page }) => {
  test.skip(viewportWidth(page) !== 1920, "HTTP checks need one project");
  for (const path of ["/", "/recipes", `/api/cookie-types/${randomUUID()}/image`]) {
    const response = await page.request.get(path);
    const h = response.headers();
    const csp = Object.fromEntries(
      (h["content-security-policy"] ?? "").split(";").map((part) => {
        const [name = "", ...values] = part.trim().split(/\s+/);
        return [name, values.join(" ")];
      }),
    );
    expect(csp["default-src"], path).toBe("'self'");
    expect(csp["script-src"], path).toBe("'self' 'unsafe-inline'");
    expect(csp["style-src"]).toBe("'self' 'unsafe-inline'");
    expect(csp["img-src"]).toBe("'self' data: blob:");
    for (const name of ["connect-src", "font-src", "form-action", "base-uri"])
      expect(csp[name], name).toBe("'self'");
    expect(csp["object-src"]).toBe("'none'");
    expect(csp["frame-ancestors"]).toBe("'none'");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["cross-origin-opener-policy"]).toBe("same-origin");
    expect(h["permissions-policy"]).toMatch(/camera=\(\).*microphone=\(\).*geolocation=\(\)/);
    expect(h["x-powered-by"]).toBeUndefined();
  }
  await gotoReady(page, "/recipes");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});
