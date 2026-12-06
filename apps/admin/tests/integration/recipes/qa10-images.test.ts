// QA10 (M11, independent): hostile inputs for the NEW cookie type image upload and image route
// (D-43, ARCH §9 Uploads). Requirements: JPG/PNG/WebP only, at most 2 MB (2,097,152 bytes), type
// read from the content (never the name or the browser's MIME type), stored privately, served
// only to signed-in (non-disabled) admins, no file left behind by a refused or racing upload.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as imageRoute } from "@/app/api/cookie-types/[id]/image/route";
import { removeCookieTypeImage, uploadCookieTypeImage } from "@/features/recipes/actions";
import { createCookieType } from "@/features/recipes/service";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin, redirectTarget, signIn, useCookie } from "../../helpers/auth";
import { makeIngredient } from "../../helpers/inventory";
import { cookieTypeInput } from "../../helpers/recipes";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const MB2 = 2 * 1024 * 1024;
const prisma = createTestPrisma();
const storage = mkdtempSync(path.join(tmpdir(), "haru-qa10-images-"));
const folder = path.join(storage, "cookie-types");
const previousDir = process.env.IMAGE_STORAGE_DIR;
let cookie = "";
let adminId = "";
let recipeId = "";

const stored = () => {
  try {
    return readdirSync(folder).sort();
  } catch {
    return [];
  }
};
const imagePath = async () =>
  (await prisma.recipe.findUniqueOrThrow({ where: { id: recipeId } })).imagePath;

function form(entries: [string, string | File][]) {
  const data = new FormData();
  for (const [key, value] of entries) data.append(key, value);
  return data;
}
const file = (bytes: Uint8Array, name = "cookie.jpg", type = "image/jpeg") =>
  new File([new Uint8Array(bytes)], name, { type });

/** A noisy JPEG (so it doesn't compress to nothing). */
async function noiseJpeg(width = 600, height = 400) {
  const raw = Buffer.alloc(width * height * 3);
  for (let i = 0; i < raw.length; i += 1) raw[i] = (i * 7919) % 251;
  return sharp(raw, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 90 })
    .toBuffer();
}

/** Pads a JPEG to exactly `total` bytes with COM (comment) segments right after SOI: still valid. */
function padJpeg(jpeg: Buffer, total: number): Buffer {
  let need = total - jpeg.length;
  if (need < 4) throw new Error("JPEG already too big to pad");
  const segments: Buffer[] = [];
  while (need > 0) {
    let size = Math.min(need, 65_537); // 2 marker + 2 length + up to 65,533 data bytes
    if (need - size > 0 && need - size < 4) size = need - 4;
    const segment = Buffer.alloc(size, 0x20);
    segment[0] = 0xff;
    segment[1] = 0xfe;
    segment.writeUInt16BE(size - 2, 2);
    segments.push(segment);
    need -= size;
  }
  return Buffer.concat([jpeg.subarray(0, 2), ...segments, jpeg.subarray(2)]);
}

const get = (id = recipeId) =>
  imageRoute(new Request(`http://localhost:3000/api/cookie-types/${id}/image`), {
    params: Promise.resolve({ id }),
  });

beforeAll(async () => {
  process.env.IMAGE_STORAGE_DIR = storage;
  const admin = await newAdmin({ name: "QA10 image admin" });
  adminId = admin.id;
  cookie = await signIn(admin.email);
  const flour = await makeIngredient(admin.id, { name: "QA10 Flour", category: "FLOUR_GRAIN" });
  const created = await createCookieType(
    cookieTypeInput([{ ingredientId: flour, qty: "600", unit: "g" }], { name: "QA10 Photo" }),
    admin.id,
  );
  if (!created.ok) throw new Error(created.code);
  recipeId = created.data.recipeId;
});
beforeEach(async () => {
  useCookie(cookie);
  await prisma.user.update({ where: { id: adminId }, data: { disabledAt: null } });
  await prisma.recipe.update({ where: { id: recipeId }, data: { imagePath: null } });
  rmSync(folder, { recursive: true, force: true });
});
afterAll(async () => {
  process.env.IMAGE_STORAGE_DIR = previousDir;
  rmSync(storage, { recursive: true, force: true });
  await prisma.$disconnect();
});

describe("QA10 image upload: size boundary", () => {
  it("accepts a valid JPEG of exactly 2 MB (2,097,152 bytes)", async () => {
    const exact = padJpeg(await noiseJpeg(), MB2);
    expect(exact.length).toBe(MB2);
    const result = await uploadCookieTypeImage(
      form([
        ["recipeId", recipeId],
        ["image", file(exact)],
      ]),
    );
    expect(result).toEqual({ ok: true, data: { recipeId } });
    expect(stored()).toEqual([await imagePath()]);
  });

  it("refuses the same JPEG one byte over 2 MB and stores nothing", async () => {
    const over = padJpeg(await noiseJpeg(), MB2 + 1);
    const result = await uploadCookieTypeImage(
      form([
        ["recipeId", recipeId],
        ["image", file(over)],
      ]),
    );
    expect(result.ok).toBe(false);
    expect(await imagePath()).toBeNull();
    expect(stored()).toEqual([]);
  });
});

describe("QA10 image upload: type comes from the content", () => {
  it("accepts a real PNG whatever name and MIME type the sender claims, and stores WebP", async () => {
    const png = await sharp(await noiseJpeg(200, 150))
      .png()
      .toBuffer();
    const result = await uploadCookieTypeImage(
      form([
        ["recipeId", recipeId],
        ["image", file(png, "evil.html", "text/html")],
      ]),
    );
    expect(result.ok).toBe(true);
    const name = (await imagePath()) ?? "";
    expect(name).toMatch(/\.webp$/);
    expect((await sharp(readFileSync(path.join(folder, name))).metadata()).format).toBe("webp");
  });

  it("re-encodes a PNG/HTML polyglot so the stored file carries no trailing script", async () => {
    const png = await sharp(await noiseJpeg(200, 150))
      .png()
      .toBuffer();
    const polyglot = Buffer.concat([png, Buffer.from("<script>alert(document.cookie)</script>")]);
    const result = await uploadCookieTypeImage(
      form([
        ["recipeId", recipeId],
        ["image", file(polyglot, "x.png", "image/png")],
      ]),
    );
    // Either refused, or accepted with the trailer stripped by re-encoding.
    if (result.ok) {
      const bytes = readFileSync(path.join(folder, (await imagePath()) ?? ""));
      expect(bytes.includes(Buffer.from("<script"))).toBe(false);
    } else {
      expect(stored()).toEqual([]);
    }
  });

  it.each([
    ["RIFF but WAVE, not WEBP", Buffer.from("RIFF$\u0000\u0000\u0000WAVEfmt ", "latin1")],
    [
      "a WebP signature followed by garbage",
      Buffer.from("RIFF\u0000\u0000\u0000\u0000WEBPjunkjunk", "latin1"),
    ],
    [
      "a JPEG signature followed by HTML",
      Buffer.from("\xff\xd8\xff<html><script>1</script>", "latin1"),
    ],
    ["a BMP", Buffer.from("BM\u0000\u0000\u0000\u0000\u0000\u0000", "latin1")],
    ["a PDF named .jpg", Buffer.from("%PDF-1.7\n%âãÏÓ\n1 0 obj")],
  ])("refuses %s and stores nothing", async (_label, bytes) => {
    const result = await uploadCookieTypeImage(
      form([
        ["recipeId", recipeId],
        ["image", file(bytes)],
      ]),
    );
    expect(result).toMatchObject({ ok: false });
    expect(await imagePath()).toBeNull();
    expect(stored()).toEqual([]);
  });
});

describe("QA10 image upload: malformed form data", () => {
  it("answers VALIDATION, without throwing, for malformed forms", async () => {
    const jpeg = file(await noiseJpeg(50, 50));
    const cases: [string, [string, string | File][]][] = [
      ["no image field", [["recipeId", recipeId]]],
      [
        "image sent as text",
        [
          ["recipeId", recipeId],
          ["image", "\xff\xd8\xff"],
        ],
      ],
      [
        "empty file",
        [
          ["recipeId", recipeId],
          ["image", new File([], "e.jpg", { type: "image/jpeg" })],
        ],
      ],
      ["no recipeId", [["image", jpeg]]],
    ];
    for (const [label, entries] of cases) {
      const result = await uploadCookieTypeImage(form(entries));
      expect(result, label).toMatchObject({ ok: false, code: "VALIDATION" });
    }
    expect(stored()).toEqual([]);
  });

  it.each(["not-a-uuid", "../../etc/passwd", "", "0199f0aa-1234-7abc-8def-0123456789ab\u0000"])(
    "answers VALIDATION or NOT_FOUND for the recipe id %j and stores nothing",
    async (id) => {
      const result = await uploadCookieTypeImage(
        form([
          ["recipeId", id],
          ["image", file(await noiseJpeg(50, 50))],
        ]),
      );
      expect(result.ok).toBe(false);
      expect(stored()).toEqual([]);
    },
  );

  it("answers VALIDATION (not a crash) when called with a plain object instead of FormData", async () => {
    const result = await uploadCookieTypeImage({ recipeId, image: "x" } as unknown as FormData);
    expect(result).toMatchObject({ ok: false, code: "VALIDATION" });
  });

  it("answers VALIDATION for a remove call with a bad id", async () => {
    expect(await removeCookieTypeImage({ recipeId: "../x" })).toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
    expect(await removeCookieTypeImage("nonsense")).toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
  });
});

describe("QA10 image upload: races and access", () => {
  it("parallel uploads leave exactly one file on disk, the one the row points at", async () => {
    const bytes = await Promise.all([1, 2, 3, 4, 5].map((n) => noiseJpeg(100 + n * 10, 80)));
    const results = await Promise.all(
      bytes.map((b) =>
        uploadCookieTypeImage(
          form([
            ["recipeId", recipeId],
            ["image", file(b)],
          ]),
        ),
      ),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    expect(stored()).toEqual([await imagePath()]);
  });

  it("parallel upload and remove leave the disk consistent with the row", async () => {
    await uploadCookieTypeImage(
      form([
        ["recipeId", recipeId],
        ["image", file(await noiseJpeg())],
      ]),
    );
    await Promise.all([
      uploadCookieTypeImage(
        form([
          ["recipeId", recipeId],
          ["image", file(await noiseJpeg(300, 200))],
        ]),
      ),
      removeCookieTypeImage({ recipeId }),
    ]);
    const name = await imagePath();
    expect(stored()).toEqual(name ? [name] : []);
  });

  it("a disabled admin can neither upload nor fetch the image", async () => {
    await uploadCookieTypeImage(
      form([
        ["recipeId", recipeId],
        ["image", file(await noiseJpeg())],
      ]),
    );
    const before = stored();
    await prisma.user.update({ where: { id: adminId }, data: { disabledAt: new Date() } });
    expect((await get()).status).toBe(401);
    const error = await uploadCookieTypeImage(
      form([
        ["recipeId", recipeId],
        ["image", file(await noiseJpeg(90, 90))],
      ]),
    ).catch((e: unknown) => e);
    expect(redirectTarget(error)).toBe("/login");
    const removeError = await removeCookieTypeImage({ recipeId }).catch((e: unknown) => e);
    expect(redirectTarget(removeError)).toBe("/login");
    expect(stored()).toEqual(before);
  });

  it.each(["%2e%2e", "..", ".env", "0199F0AA-1234-7ABC-8DEF-0123456789AB", "a".repeat(5000)])(
    "the image route answers 404 for the hostile id %j",
    async (id) => {
      expect((await get(id)).status).toBe(404);
    },
  );
});
