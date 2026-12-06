// QA2: M0 acceptance "Favicon and apple-touch icon are served and come from the logo" and
// ARCH §7.1 (icon.png 512, apple-icon.png 180, favicon.ico 16/32/48, manifest icon-192/512.png,
// logo-512.png, mark-256.png; square, never stretched or cropped). brand.spec.ts only checks that
// the files are served, not that they still match the sources.
// Small icons use the cookie mark (public/brand/logo-mark.png, D-56); logo-512.png is the full logo.
// The stacked logo (logo-full.png) and its cream disc (logo-full-circle.png) are D-57.
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const file = (p: string) => path.join(root, p);
const LOGO = file("public/brand/logo.png");
const MARK = file("public/brand/logo-mark.png");
const STACKED = file("public/brand/logo-full.png");
const CIRCLE = file("public/brand/logo-full-circle.png");
const CREAM = "#fdf8f1"; // BRAND_BACKGROUND
const transparent = { r: 0, g: 0, b: 0, alpha: 0 };

/** The mark as scripts/generate-icons.ts draws it: trimmed, fitted, padded per side. */
async function expectedMark(size: number, padding: number, background?: string) {
  const trimmed = await sharp(MARK).trim().png().toBuffer();
  const pad = Math.round(size * padding);
  const fitted = await sharp(trimmed)
    .resize(size - 2 * pad, size - 2 * pad, { fit: "contain", background: transparent })
    .png()
    .toBuffer();
  const square = await sharp({
    create: { width: size, height: size, channels: 4, background: background ?? transparent },
  })
    .composite([{ input: fitted, left: pad, top: pad }])
    .png()
    .toBuffer();
  const img = sharp(square);
  if (background) img.flatten({ background });
  return img.ensureAlpha().raw().toBuffer();
}

async function expectedLogo(size: number) {
  return sharp(LOGO)
    .resize(size, size, { fit: "contain", background: transparent })
    .ensureAlpha()
    .raw()
    .toBuffer();
}

/** Mean absolute RGBA difference (0..255). */
async function difference(iconPath: string, expected: Buffer) {
  const actual = await sharp(iconPath).ensureAlpha().raw().toBuffer();
  expect(actual.length, `${iconPath} has the expected pixel count`).toBe(expected.length);
  let sum = 0;
  for (let i = 0; i < expected.length; i++) sum += Math.abs((expected[i] ?? 0) - (actual[i] ?? 0));
  return sum / expected.length;
}

describe("brand icons", () => {
  it("keeps the four sources in public/brand", async () => {
    for (const source of [LOGO, MARK, STACKED, CIRCLE]) {
      const meta = await sharp(source).metadata();
      expect(meta.format).toBe("png");
      expect(meta.width).toBeGreaterThan(512);
      expect(meta.hasAlpha).toBe(true);
    }
  });

  it.each([
    ["src/app/icon.png", 512],
    ["src/app/apple-icon.png", 180],
    ["public/brand/icon-192.png", 192],
    ["public/brand/icon-512.png", 512],
    ["public/brand/logo-512.png", 512],
    ["public/brand/mark-256.png", 256],
  ])("%s is a %i px square png", async (p, size) => {
    const meta = await sharp(file(p)).metadata();
    expect(meta.format).toBe("png");
    expect([meta.width, meta.height]).toEqual([size, size]);
  });

  it("icon.png and mark-256.png are the current mark fitted into a square", async () => {
    expect(await difference(file("src/app/icon.png"), await expectedMark(512, 0.06))).toBeLessThan(
      2,
    );
    expect(
      await difference(file("public/brand/mark-256.png"), await expectedMark(256, 0)),
    ).toBeLessThan(2);
  });

  it("logo-512.png is the current full logo (not stale, cropped or recoloured)", async () => {
    expect(
      await difference(file("public/brand/logo-512.png"), await expectedLogo(512)),
    ).toBeLessThan(2);
  });

  it.each([
    ["src/app/apple-icon.png", 180],
    ["public/brand/icon-192.png", 192],
    ["public/brand/icon-512.png", 512],
  ])(
    "%s is the mark on an opaque cream square (iOS and Android would fill transparency)",
    async (p, size) => {
      const { isOpaque } = await sharp(file(p)).stats();
      expect(isOpaque).toBe(true);
      expect(await difference(file(p), await expectedMark(size, 0.14, CREAM))).toBeLessThan(2);
    },
  );

  it("logo-full-480.png is the current stacked logo, trimmed, at its own portrait proportions", async () => {
    const trimmed = await sharp(STACKED).trim().png().toBuffer();
    const source = await sharp(trimmed).metadata();
    const meta = await sharp(file("public/brand/logo-full-480.png")).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBe(480);
    expect(meta.height).toBe(Math.round((480 * source.height) / source.width));
    const expected = await sharp(trimmed).resize({ width: 480 }).ensureAlpha().raw().toBuffer();
    expect(await difference(file("public/brand/logo-full-480.png"), expected)).toBeLessThan(2);
  });

  it("the public site's stacked logo and footer disc are built from the current sources", async () => {
    const full = await sharp(file("../web/public/brand/logo-full.webp")).metadata();
    const stacked = await sharp(file("public/brand/logo-full-480.png")).metadata();
    expect(full.format).toBe("webp");
    expect([full.width, full.height]).toEqual([stacked.width, stacked.height]);

    const circle = await sharp(file("../web/public/brand/logo-circle.webp")).metadata();
    expect(circle.format).toBe("webp");
    expect([circle.width, circle.height]).toEqual([224, 224]);
    // Lossy WebP keeps arbitrary colour under fully transparent pixels, so compare the disc as the
    // footer shows it: over its wine background.
    const onFooter = { background: "#3f1410" }; // apps/web/src/app/globals.css --ink
    const expected = await sharp(CIRCLE)
      .resize(224, 224, { fit: "contain", background: transparent })
      .flatten(onFooter)
      .raw()
      .toBuffer();
    const actual = await sharp(file("../web/public/brand/logo-circle.webp"))
      .flatten(onFooter)
      .raw()
      .toBuffer();
    expect(actual.length).toBe(expected.length);
    let sum = 0;
    for (let i = 0; i < actual.length; i++) sum += Math.abs((actual[i] ?? 0) - (expected[i] ?? 0));
    expect(sum / actual.length).toBeLessThan(3);
  });

  it("favicon.ico holds 16, 32 and 48 px images", async () => {
    const ico = await readFile(file("src/app/favicon.ico"));
    expect(ico.readUInt16LE(0)).toBe(0); // reserved
    expect(ico.readUInt16LE(2)).toBe(1); // 1 = icon
    const count = ico.readUInt16LE(4);
    const sizes = Array.from({ length: count }, (_, i) => ico.readUInt8(6 + i * 16) || 256);
    expect(sizes.sort((x, y) => x - y)).toEqual([16, 32, 48]);
  });

  it("the 48 px favicon image matches the mark", async () => {
    const ico = await readFile(file("src/app/favicon.ico"));
    const count = ico.readUInt16LE(4);
    for (let i = 0; i < count; i++) {
      const entry = 6 + i * 16;
      if (ico.readUInt8(entry) !== 48) continue;
      const size = ico.readUInt32LE(entry + 8);
      const offset = ico.readUInt32LE(entry + 12);
      // png-to-ico stores small sizes as a 32-bit BMP DIB: 40-byte header, BGRA rows bottom-up.
      const dib = ico.subarray(offset, offset + size);
      expect(dib.readUInt32LE(0)).toBe(40);
      expect(dib.readUInt16LE(14)).toBe(32);
      const actual = Buffer.alloc(48 * 48 * 4);
      for (let y = 0; y < 48; y++) {
        for (let x = 0; x < 48; x++) {
          const src = 40 + ((47 - y) * 48 + x) * 4;
          const dst = (y * 48 + x) * 4;
          actual[dst] = dib[src + 2] ?? 0;
          actual[dst + 1] = dib[src + 1] ?? 0;
          actual[dst + 2] = dib[src] ?? 0;
          actual[dst + 3] = dib[src + 3] ?? 0;
        }
      }
      const expected = await expectedMark(48, 0.02);
      expect(actual.length).toBe(expected.length);
      let sum = 0;
      for (let j = 0; j < actual.length; j++)
        sum += Math.abs((actual[j] ?? 0) - (expected[j] ?? 0));
      expect(sum / actual.length).toBeLessThan(2);
      return;
    }
    throw new Error("no 48 px image in favicon.ico");
  });
});
