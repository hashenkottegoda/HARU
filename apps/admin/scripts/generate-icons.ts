// Builds every icon and logo size from the four brand sources, for the admin app and for the public
// site in apps/web/public/, plus the auto-reply's signature card (scripts/email-signature.ts).
// Run with `pnpm icons` whenever a source changes, and commit the output.
//
// - public/brand/logo.png: the badge (cream disc with "HARU COOKIES"). Used where a round, square
//   logo is wanted: the email card, the 512 px badge and the site's structured-data logo.
// - public/brand/logo-full.png: the cookie over "HARU COOKIES" with no badge, on transparency. The
//   lettering is far larger than in the badge, so it is used where the name should be read: login,
//   404, the loading splash and the public site's hero and 404.
// - public/brand/logo-full-circle.png: the stacked logo on a cream disc (square). Used where the
//   logo sits on a dark surface: the public site's chocolate footer.
// - public/brand/logo-mark.png: the cookie mark alone, on transparency. Used where the logo is
//   small (favicons, app icons, the sidebar and top bar), where the lettering would be unreadable.
//
// None is ever stretched or cropped: the empty transparent margin of the mark and the stacked logo
// is trimmed. The stacked logo keeps its own (portrait) proportions; the others are fitted
// ("contain") into a square and padded. Padding is transparent except for the apple-touch and
// manifest icons, which get an opaque cream square (iOS and Android would otherwise fill the
// transparency with black or white).
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import pngToIco from "png-to-ico";
import sharp, { type Color, type OutputInfo } from "sharp";
import { BRAND_BACKGROUND } from "../src/lib/brand";
import { buildEmailSignature } from "./email-signature";

const root = path.resolve(import.meta.dirname, "..");
const logo = path.join(root, "public/brand/logo.png");
const markSource = path.join(root, "public/brand/logo-mark.png");
const stackedSource = path.join(root, "public/brand/logo-full.png");
const circleSource = path.join(root, "public/brand/logo-full-circle.png");
const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
const cream = BRAND_BACKGROUND;

/** Mark padding as a share of the square, per side. Favicons are tight so the cookie stays legible. */
const MARK_PADDING = { favicon: 0.02, app: 0.06, tile: 0.14 } as const;

function fullLogo(size: number) {
  return sharp(logo).resize(size, size, { fit: "contain", background: transparent });
}

/** The mark, its transparent margin trimmed, fitted into a square with `padding` per side. */
async function mark(size: number, padding: number, background: Color = transparent) {
  const trimmed = await sharp(markSource).trim().png().toBuffer();
  const pad = Math.round(size * padding);
  const inner = size - 2 * pad;
  const fitted = await sharp(trimmed)
    .resize(inner, inner, { fit: "contain", background: transparent })
    .png()
    .toBuffer();
  const square = sharp({ create: { width: size, height: size, channels: 4, background } })
    .composite([{ input: fitted, left: pad, top: pad }])
    .png();
  // Re-open so later operations (flatten, webp) apply after the composite.
  return sharp(await square.toBuffer());
}

/** The stacked logo, its transparent margin trimmed, `width` px wide at its own proportions. */
async function stacked(width: number) {
  const trimmed = await sharp(stackedSource).trim().png().toBuffer();
  return sharp(trimmed).resize({ width });
}

async function main() {
  await mkdir(path.join(root, "public/brand"), { recursive: true });
  await mkdir(path.join(root, "../web/public/brand/email"), { recursive: true });
  const out = (file: string) => path.join(root, file);

  const outputs: [string, () => Promise<OutputInfo>][] = [
    // Admin app
    [
      "src/app/icon.png",
      async () => (await mark(512, MARK_PADDING.app)).toFile(out("src/app/icon.png")),
    ],
    [
      "src/app/apple-icon.png",
      async () =>
        (await mark(180, MARK_PADDING.tile, cream))
          .flatten({ background: cream })
          .toFile(out("src/app/apple-icon.png")),
    ],
    [
      "public/brand/icon-192.png",
      async () =>
        (await mark(192, MARK_PADDING.tile, cream))
          .flatten({ background: cream })
          .toFile(out("public/brand/icon-192.png")),
    ],
    [
      "public/brand/icon-512.png",
      async () =>
        (await mark(512, MARK_PADDING.tile, cream))
          .flatten({ background: cream })
          .toFile(out("public/brand/icon-512.png")),
    ],
    [
      "public/brand/logo-512.png",
      () => fullLogo(512).png().toFile(out("public/brand/logo-512.png")),
    ],
    [
      "public/brand/mark-256.png",
      async () => (await mark(256, 0)).toFile(out("public/brand/mark-256.png")),
    ],
    [
      "public/brand/logo-full-480.png",
      async () => (await stacked(480)).png().toFile(out("public/brand/logo-full-480.png")),
    ],
    // Public site (apps/web/public/, served at harucookies.com)
    [
      "../web/public/brand/logo-full.webp",
      async () =>
        (await stacked(480))
          .webp({ quality: 90 })
          .toFile(out("../web/public/brand/logo-full.webp")),
    ],
    [
      "../web/public/brand/logo.webp",
      () => fullLogo(360).webp({ quality: 85 }).toFile(out("../web/public/brand/logo.webp")),
    ],
    [
      "../web/public/brand/logo-circle.webp",
      () =>
        sharp(circleSource)
          .resize(224, 224, { fit: "contain", background: transparent })
          .webp({ quality: 90 })
          .toFile(out("../web/public/brand/logo-circle.webp")),
    ],
    [
      "../web/public/icon-192.png",
      async () =>
        (await mark(192, MARK_PADDING.tile, cream))
          .flatten({ background: cream })
          .toFile(out("../web/public/icon-192.png")),
    ],
    [
      "../web/public/apple-touch-icon.png",
      async () =>
        (await mark(180, MARK_PADDING.tile, cream))
          .flatten({ background: cream })
          .toFile(out("../web/public/apple-touch-icon.png")),
    ],
  ];
  for (const [file, write] of outputs) {
    const info = await write();
    console.log(`${file} ${info.width}x${info.height} ${info.size} bytes`);
  }

  const icoSizes = [16, 32, 48];
  const pngs = await Promise.all(
    icoSizes.map(async (size) => (await mark(size, MARK_PADDING.favicon)).toBuffer()),
  );
  const ico = await pngToIco(pngs);
  await writeFile(out("src/app/favicon.ico"), ico);
  await writeFile(out("../web/public/favicon.ico"), ico);
  console.log(`src/app/favicon.ico and ../web/public/favicon.ico ${icoSizes.join("/")}`);

  for (const line of await buildEmailSignature(root, logo)) console.log(line);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
