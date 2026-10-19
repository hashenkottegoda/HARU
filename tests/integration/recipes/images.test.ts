// M11: cookie type images (D-43). Uploads through the Server Action are checked by their bytes,
// re-encoded as WebP without metadata, stored under a random name in a private folder and served
// only to signed-in admins by /api/cookie-types/[id]/image. Replacing or removing deletes the old
// file; refused uploads leave nothing behind.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as imageRoute } from "@/app/api/cookie-types/[id]/image/route";
import { removeCookieTypeImage, uploadCookieTypeImage } from "@/features/recipes/actions";
import { detectImageType } from "@/features/recipes/image-type";
import { createCookieType } from "@/features/recipes/service";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin, redirectTarget, signIn, useCookie } from "../../helpers/auth";
import { makeIngredient } from "../../helpers/inventory";
import { cookieTypeInput } from "../../helpers/recipes";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prisma = createTestPrisma();
const storage = mkdtempSync(path.join(tmpdir(), "haru-images-"));
const folder = path.join(storage, "cookie-types");
let cookie = "";
let recipeId = "";
const previousDir = process.env.IMAGE_STORAGE_DIR;

const stored = () => {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
};

async function png(width = 1600, height = 1200) {
  return sharp({ create: { width, height, channels: 3, background: "#c47a3a" } })
    .png()
    .toBuffer();
}

function form(bytes: Uint8Array, { name = "cookie.png", type = "image/png", id = recipeId } = {}) {
  const data = new FormData();
  data.set("recipeId", id);
  data.set("image", new File([new Uint8Array(bytes)], name, { type }));
  return data;
}

async function imagePath() {
  return (await prisma.recipe.findUniqueOrThrow({ where: { id: recipeId } })).imagePath;
}

const get = (id = recipeId) =>
  imageRoute(new Request(`http://localhost:3000/api/cookie-types/${id}/image`), {
    params: Promise.resolve({ id }),
  });

beforeAll(async () => {
  process.env.IMAGE_STORAGE_DIR = storage;
  const admin = await newAdmin({ name: "Image admin" });
  cookie = await signIn(admin.email);
  const flour = await makeIngredient(admin.id, { name: "Flour", category: "FLOUR_GRAIN" });
  const created = await createCookieType(
    cookieTypeInput([{ ingredientId: flour, qty: "600", unit: "g" }], { name: "Photo cookie" }),
    admin.id,
  );
  if (!created.ok) throw new Error(created.code);
  recipeId = created.data.recipeId;
});
beforeEach(async () => {
  useCookie(cookie);
  await prisma.recipe.update({ where: { id: recipeId }, data: { imagePath: null } });
  rmSync(folder, { recursive: true, force: true });
});
afterAll(async () => {
  process.env.IMAGE_STORAGE_DIR = previousDir;
  rmSync(storage, { recursive: true, force: true });
  await prisma.$disconnect();
});

describe("uploading a cookie type image", () => {
  it("stores a re-encoded WebP of at most 1,200 px under a random name", async () => {
    expect(await uploadCookieTypeImage(form(await png()))).toEqual({
      ok: true,
      data: { recipeId },
    });
    const name = await imagePath();
    expect(name).toMatch(/^[0-9a-f-]{36}\.webp$/);
    expect(stored()).toEqual([name]);
    const file = readFileSync(path.join(folder, name ?? ""));
    expect(detectImageType(file)).toBe("webp");
    const meta = await sharp(file).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", 1200, 900]);
  });

  it("drops the photo's metadata (EXIF, GPS)", async () => {
    const jpeg = await sharp(await png(400, 300))
      .jpeg()
      .withExif({ IFD0: { Artist: "Owner" }, IFD3: { GPSLatitudeRef: "N" } })
      .toBuffer();
    expect((await sharp(jpeg).metadata()).exif).toBeDefined();
    expect((await uploadCookieTypeImage(form(jpeg, { type: "image/jpeg" }))).ok).toBe(true);
    const file = readFileSync(path.join(folder, (await imagePath()) ?? ""));
    expect((await sharp(file).metadata()).exif).toBeUndefined();
  });

  it("replacing deletes the old file, and removing deletes the image", async () => {
    await uploadCookieTypeImage(form(await png()));
    const first = await imagePath();
    await uploadCookieTypeImage(form(await png(800, 800)));
    const second = await imagePath();
    expect(second).not.toBe(first);
    expect(stored()).toEqual([second]);

    expect(await removeCookieTypeImage({ recipeId })).toEqual({ ok: true, data: { recipeId } });
    expect(await imagePath()).toBeNull();
    expect(stored()).toEqual([]);
  });

  it.each([
    ["an SVG named .png", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
    ["an HTML page", Buffer.from("<!doctype html><script>alert(1)</script>")],
    ["a GIF", Buffer.from("GIF89a\u0001\u0000\u0001\u0000")],
    [
      "a PNG signature followed by garbage",
      Buffer.from("\x89PNG\r\n\x1a\nnot really a png", "latin1"),
    ],
  ])("refuses %s and stores nothing", async (_label, bytes) => {
    const result = await uploadCookieTypeImage(form(bytes));
    expect(result).toMatchObject({ ok: false, code: "INVALID_IMAGE" });
    expect(await imagePath()).toBeNull();
    expect(stored().filter((name) => !name.endsWith(".partial"))).toEqual([]);
    expect(stored()).toEqual([]);
  });

  it("refuses images larger than 2 MB before reading them", async () => {
    const big = Buffer.alloc(2 * 1024 * 1024 + 1);
    big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const result = await uploadCookieTypeImage(form(big));
    expect(result).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(result.ok ? null : result.fieldErrors?.image).toEqual([
      "The image must be 2 MB or smaller",
    ]);
    expect(stored()).toEqual([]);
  });

  it("refuses an image with too many pixels to decode safely", async () => {
    const bomb = await sharp({
      create: { width: 8000, height: 6000, channels: 3, background: "#ffffff" },
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(bomb.length).toBeLessThan(2 * 1024 * 1024);
    expect(await uploadCookieTypeImage(form(bomb))).toMatchObject({
      ok: false,
      code: "INVALID_IMAGE",
    });
    expect(stored()).toEqual([]);
  });

  it("refuses an unknown cookie type and keeps no file", async () => {
    const result = await uploadCookieTypeImage(
      form(await png(), { id: "0199f0aa-1234-7abc-8def-0123456789ab" }),
    );
    expect(result).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(stored()).toEqual([]);
  });

  it("refuses a call without an admin session", async () => {
    useCookie(null);
    const error = await uploadCookieTypeImage(form(await png())).catch((e: unknown) => e);
    expect(redirectTarget(error)).toBe("/login");
    expect(stored()).toEqual([]);
  });
});

describe("serving a cookie type image", () => {
  it("serves the stored WebP to a signed-in admin, privately cached", async () => {
    await uploadCookieTypeImage(form(await png()));
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const body = Buffer.from(await response.arrayBuffer());
    expect(body).toEqual(readFileSync(path.join(folder, (await imagePath()) ?? "")));
  });

  it("answers 401 without a session and with a forged one", async () => {
    await uploadCookieTypeImage(form(await png()));
    useCookie(null);
    expect((await get()).status).toBe(401);
    useCookie("better-auth.session_token=forged.signature");
    expect((await get()).status).toBe(401);
  });

  it("answers 404 for no image, an unknown or malformed id, or a missing file", async () => {
    expect((await get()).status).toBe(404);
    expect((await get("0199f0aa-1234-7abc-8def-0123456789ab")).status).toBe(404);
    expect((await get("..%2F..%2F.env")).status).toBe(404);
    await uploadCookieTypeImage(form(await png()));
    rmSync(folder, { recursive: true, force: true });
    expect((await get()).status).toBe(404);
  });

  it("never serves a stored path that isn't one of its own file names", async () => {
    await prisma.recipe.update({ where: { id: recipeId }, data: { imagePath: "../../.env" } });
    await expect(get()).rejects.toThrow("Not a stored image name.");
  });
});
