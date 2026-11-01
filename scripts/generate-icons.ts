// Builds the favicon, app icons and in-app logo sizes from public/brand/logo.png, and the
// same set for the public site in site/ (logo, favicon, touch icons), and the auto-reply's
// signature card (scripts/email-signature.ts).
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
import { buildEmailSignature } from "./email-signature";

const root = path.resolve(import.meta.dirname, "..");
const source = path.join(root, "public/brand/logo.png");
const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
const cream = BRAND_BACKGROUND;

function square(size: number, background: Color = transparent) {
  return sharp(source).resize(size, size, { fit: "contain", background });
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
    ["site/icon-192.png", square(192).png().toFile(path.join(root, "site/icon-192.png"))],
    [
      "site/apple-touch-icon.png",
      square(180, cream)
        .flatten({ background: cream })
        .png()
        .toFile(path.join(root, "site/apple-touch-icon.png")),
    ],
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

  for (const line of await buildEmailSignature(root, source)) console.log(line);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
