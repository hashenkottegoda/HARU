// M11: cookie type images (D-43) through the UI: upload on "Edit details", shown on the cookie
// type page and the list, refused files explained, removed again. Bytes, re-encoding and access
// rules are covered in tests/integration/recipes/images.test.ts.
import { randomUUID } from "node:crypto";
import sharp from "sharp";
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

async function seedCookieType(name: string) {
  const prisma = createTestPrisma();
  try {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: SHARED_ADMIN.email } });
    const recipe = await prisma.recipe.create({
      data: { name, nameKey: name.toLowerCase(), createdById: admin.id },
    });
    return recipe.id;
  } finally {
    await prisma.$disconnect();
  }
}

test("an image can be uploaded, is shown on the page and the list, and can be removed", async ({
  page,
}, testInfo) => {
  test.skip(![360, 1280].includes(viewportWidth(page)), "runs at 360 and 1280");
  const name = `Photo ${randomUUID().slice(0, 6)}`;
  const id = await seedCookieType(name);
  const png = await sharp({
    create: { width: 1600, height: 1200, channels: 3, background: "#c47a3a" },
  })
    .png()
    .toBuffer();

  await gotoReady(page, `/recipes/${id}/edit`);
  const form = page.getByRole("form", { name: "Cookie type image" });
  const input = form.getByLabel(/^Image/);

  // A file that isn't an image is explained next to the field, linked for screen readers.
  await input.setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("hi"),
  });
  await form.getByRole("button", { name: "Upload image" }).click();
  await expect(input).toHaveAccessibleDescription(/Upload a JPG, PNG or WebP image/);

  await input.setInputFiles({ name: "cookie.png", mimeType: "image/png", buffer: png });
  await form.getByRole("button", { name: "Upload image" }).click();
  await expect(form.getByRole("status")).toHaveText("Image saved.", { timeout: 15_000 });
  const preview = form.locator(`img[src^="/api/cookie-types/${id}/image"]`);
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1200);
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page, testInfo);

  await gotoReady(page, `/recipes/${id}`);
  await expect(page.locator(`main img[src^="/api/cookie-types/${id}/image"]`)).toBeVisible();
  await gotoReady(page, "/recipes");
  const card = page.getByRole("listitem").filter({ hasText: name });
  await expect(card.locator("img")).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await gotoReady(page, `/recipes/${id}/edit`);
  await form.getByRole("button", { name: "Remove image" }).click();
  await expect(form.getByRole("status")).toHaveText("Image removed.", { timeout: 15_000 });
  await expect(preview).toHaveCount(0);
});

test("the image address is refused to a signed-out visitor", async ({ browser, viewport }) => {
  test.skip(viewport?.width !== 1280, "run once");
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const response = await context.request.get(
    "/api/cookie-types/0199f0aa-1234-7abc-8def-0123456789ab/image",
  );
  expect(response.status()).toBe(401);
  await context.close();
});
