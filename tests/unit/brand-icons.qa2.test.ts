// QA2: M0 acceptance "Favicon and apple-touch icon are served and come from the logo" and
// ARCH §7.1 (icon.png 512, apple-icon.png 180, favicon.ico 16/32/48, logo-192/512.png,
// logo-256.webp; square, never stretched or cropped). brand.spec.ts only checks that the files
// are served, not that they still match public/brand/logo.png.
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const file = (p: string) => path.join(root, p);
const LOGO = file("public/brand/logo.png");

/** Mean absolute RGBA difference (0..255) between an icon and the logo fitted the same way. */
async function differenceFromLogo(iconPath: string, size: number, flattenOn?: string) {
  let expected = sharp(LOGO).resize(size, size, {
    fit: "contain",
    background: flattenOn ?? { r: 0, g: 0, b: 0, alpha: 0 },
  });
  if (flattenOn) expected = expected.flatten({ background: flattenOn });
  const a = await expected.ensureAlpha().raw().toBuffer();
  const b = await sharp(iconPath).ensureAlpha().raw().toBuffer();
  expect(b.length, `${iconPath} has the expected pixel count`).toBe(a.length);
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return sum / a.length;
}

describe("brand icons", () => {
  it("keeps the source logo in public/brand", async () => {
    const meta = await sharp(LOGO).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBeGreaterThan(512);
  });

  it.each([
    ["src/app/icon.png", 512, "png"],
    ["src/app/apple-icon.png", 180, "png"],
    ["public/brand/logo-192.png", 192, "png"],
    ["public/brand/logo-512.png", 512, "png"],
    ["public/brand/logo-256.webp", 256, "webp"],
  ])("%s is a %i px square %s", async (p, size, format) => {
    const meta = await sharp(file(p)).metadata();
    expect(meta.format).toBe(format);
    expect([meta.width, meta.height]).toEqual([size, size]);
  });

  it.each([
    ["src/app/icon.png", 512],
    ["public/brand/logo-192.png", 192],
    ["public/brand/logo-512.png", 512],
  ])(
    "%s is the current logo fitted into a square (not stale, cropped or recoloured)",
    async (p, size) => {
      expect(await differenceFromLogo(file(p), size)).toBeLessThan(2);
    },
  );

  it("apple-icon.png is the logo on an opaque cream square (iOS would fill transparency black)", async () => {
    const { channels, isOpaque } = await sharp(file("src/app/apple-icon.png")).stats();
    expect(isOpaque).toBe(true);
    expect(channels.length).toBeGreaterThanOrEqual(3);
    expect(await differenceFromLogo(file("src/app/apple-icon.png"), 180, "#fef7ec")).toBeLessThan(
      2,
    );
  });

  it("favicon.ico holds 16, 32 and 48 px images", async () => {
    const ico = await readFile(file("src/app/favicon.ico"));
    expect(ico.readUInt16LE(0)).toBe(0); // reserved
    expect(ico.readUInt16LE(2)).toBe(1); // 1 = icon
    const count = ico.readUInt16LE(4);
    const sizes = Array.from({ length: count }, (_, i) => ico.readUInt8(6 + i * 16) || 256);
    expect(sizes.sort((x, y) => x - y)).toEqual([16, 32, 48]);
  });

  it("the 48 px favicon image matches the logo", async () => {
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
      const expected = await sharp(LOGO)
        .resize(48, 48, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .ensureAlpha()
        .raw()
        .toBuffer();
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
