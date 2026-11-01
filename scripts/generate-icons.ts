// Builds the favicon, app icons and in-app logo sizes from public/brand/logo.png, and the
// same set for the public site in site/ (logo, auto-reply email logo, favicon, touch icons).
// Run with `pnpm icons` whenever the logo changes, and commit the output.
//
// The logo is never stretched or cropped: it is fitted ("contain") into a square
// and padded. Transparent padding everywhere except the apple-touch icon, which
// iOS would otherwise fill with black.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import pngToIco from "png-to-ico";
import sharp, { type Color, type OutputInfo } from "sharp";
import { BRAND_BACKGROUND } from "../src/lib/brand";

const root = path.resolve(import.meta.dirname, "..");
const source = path.join(root, "public/brand/logo.png");
const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
const cream = BRAND_BACKGROUND;

// Contact icons for the auto-reply email signature (deploy/gmail-auto-reply.gs), styled like the
// box sticker: phone and Facebook are white on a filled rose circle, the others are rose outlines.
// Glyphs from Lucide (ISC licence). PNG because Gmail doesn't show SVG; drawn at 3x so they stay
// sharp at the 22 px they are shown at.
const EMAIL_ICON_ROSE = "#e76b8d";
const EMAIL_ICONS: Record<string, { filled: boolean; glyph: string }> = {
  phone: {
    filled: true,
    glyph:
      '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  },
  email: {
    filled: false,
    glyph:
      '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  },
  web: {
    filled: false,
    glyph:
      '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  },
  instagram: {
    filled: false,
    glyph:
      '<rect x="2" y="2" width="20" height="20" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><path d="M17.5 6.5h.01"/>',
  },
  facebook: {
    filled: true,
    glyph: '<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>',
  },
};

function emailIcon({ filled, glyph }: { filled: boolean; glyph: string }) {
  const circle = filled
    ? `<circle cx="12" cy="12" r="12" fill="${EMAIL_ICON_ROSE}"/>`
    : `<circle cx="12" cy="12" r="11.1" fill="none" stroke="${EMAIL_ICON_ROSE}" stroke-width="1.8"/>`;
  const stroke = filled ? "#ffffff" : EMAIL_ICON_ROSE;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="78" height="78" viewBox="0 0 24 24">
${circle}
<g transform="translate(6.6 6.6) scale(0.45)" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${glyph}</g>
</svg>`;
  return sharp(Buffer.from(svg)).png();
}

function square(size: number, background: Color = transparent) {
  return sharp(source).resize(size, size, { fit: "contain", background });
}

// The logo artwork without the empty part of its cream badge, for the email signature card. The
// card has the same cream, so it looks like the badge, just without the unused space. Nothing
// is cut from the artwork: the box is the bounding box of everything that isn't badge cream.
async function emailMark(width: number) {
  const { data, info } = await sharp(source).raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => (y * info.width + x) * info.channels;
  const bg = at(Math.round(info.width / 2), Math.round(info.height * 0.06)); // badge cream
  let [left, top, right, bottom] = [info.width, info.height, 0, 0];
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const i = at(x, y);
      if ((data[i + 3] ?? 0) < 250) continue;
      const diff = [0, 1, 2].reduce(
        (sum, c) => sum + Math.abs((data[i + c] ?? 0) - (data[bg + c] ?? 0)),
        0,
      );
      if (diff > 90) {
        [left, top, right, bottom] = [
          Math.min(left, x),
          Math.min(top, y),
          Math.max(right, x),
          Math.max(bottom, y),
        ];
      }
    }
  }
  const pad = Math.round((right - left) * 0.05);
  return sharp(source)
    .extract({
      left: left - pad,
      top: top - pad,
      width: right - left + 1 + 2 * pad,
      height: bottom - top + 1 + 2 * pad,
    })
    .resize({ width })
    .png();
}

async function main() {
  await mkdir(path.join(root, "public/brand"), { recursive: true });
  await mkdir(path.join(root, "site/brand/email"), { recursive: true });

  const outputs: [string, Promise<OutputInfo>][] = [
    ["src/app/icon.png", square(512).png().toFile(path.join(root, "src/app/icon.png"))],
    [
      "src/app/apple-icon.png",
      square(180, cream)
        .flatten({ background: cream })
        .png()
        .toFile(path.join(root, "src/app/apple-icon.png")),
    ],
    [
      "public/brand/logo-192.png",
      square(192).png().toFile(path.join(root, "public/brand/logo-192.png")),
    ],
    [
      "public/brand/logo-512.png",
      square(512).png().toFile(path.join(root, "public/brand/logo-512.png")),
    ],
    [
      "public/brand/logo-256.webp",
      square(256).webp({ quality: 85 }).toFile(path.join(root, "public/brand/logo-256.webp")),
    ],
    // Public site (site/, served at harucookies.com)
    [
      "site/brand/logo.webp",
      square(360).webp({ quality: 85 }).toFile(path.join(root, "site/brand/logo.webp")),
    ],
    // Loaded by the Gmail auto-reply's signature (deploy/gmail-auto-reply.gs); PNG for mail
    // clients, 3x the 88 px it is shown at.
    [
      "site/brand/email-logo.png",
      emailMark(288).then((mark) => mark.toFile(path.join(root, "site/brand/email-logo.png"))),
    ],
    ["site/icon-192.png", square(192).png().toFile(path.join(root, "site/icon-192.png"))],
    [
      "site/apple-touch-icon.png",
      square(180, cream)
        .flatten({ background: cream })
        .png()
        .toFile(path.join(root, "site/apple-touch-icon.png")),
    ],
    ...Object.entries(EMAIL_ICONS).map(([name, icon]): [string, Promise<OutputInfo>] => [
      `site/brand/email/${name}.png`,
      emailIcon(icon).toFile(path.join(root, `site/brand/email/${name}.png`)),
    ]),
  ];
  for (const [file, output] of outputs) {
    const info = await output;
    console.log(`${file} ${info.width}x${info.height} ${info.size} bytes`);
  }

  const icoSizes = [16, 32, 48];
  const pngs = await Promise.all(icoSizes.map((size) => square(size).png().toBuffer()));
  await writeFile(path.join(root, "src/app/favicon.ico"), await pngToIco(pngs));
  console.log(`src/app/favicon.ico ${icoSizes.join("/")}`);
  await writeFile(path.join(root, "site/favicon.ico"), await pngToIco(pngs));
  console.log(`site/favicon.ico ${icoSizes.join("/")}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
