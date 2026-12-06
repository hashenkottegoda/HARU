// The Gmail auto-reply's signature card (deploy/gmail-auto-reply.gs), drawn as images so it looks
// the same in light and dark mode: Gmail's dark mode recolours HTML backgrounds and text but never
// images. Styled after the box sticker: cream card, chocolate border, logo and "Your Cookie
// Moment" on the left, a rose line, then the contacts with the sticker's icons.
//
// The card is cut into slices: the logo side, and one slice per contact row, so each row can be
// its own link. The script lays them out in a table with no gaps. Sizes are in CSS px; images are
// drawn at 3x so they stay sharp. Change a contact here and in the script's settings together.
import path from "node:path";
import sharp from "sharp";

const SCALE = 3;
const WIDTH = 328;
const HEIGHT = 150;
const SPLIT = 131; // logo side | contact side
const ROW_TOP = 10;
const ROW_HEIGHT = 26;
const LOGO_HEIGHT = 94; // the logo artwork; it and the tagline are centred on the logo side
const TAGLINE_GAP = 14; // logo bottom to tagline baseline
const BROWN = "#753418";
const ROSE = "#e76b8d";
const CREAM = "#fef7ec";

// Glyphs from Lucide (ISC licence). Phone and Facebook are white on a filled rose circle, the
// others rose outlines, as on the sticker.
const ICONS = {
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
} satisfies Record<string, { filled: boolean; glyph: string }>;

/** The contact rows, top to bottom. The file names are what the script loads. */
export const SIGNATURE_ROWS = [
  { file: "phone", text: "077 448 8163" },
  { file: "email", text: "orders@harucookies.com" },
  { file: "web", text: "www.harucookies.com" },
  { file: "instagram", text: "@harucookies.co" },
  { file: "facebook", text: "Haru Cookies" },
] as const;

function icon(name: keyof typeof ICONS, x: number, y: number, size: number) {
  const { filled, glyph } = ICONS[name];
  const circle = filled
    ? `<circle cx="12" cy="12" r="12" fill="${ROSE}"/>`
    : `<circle cx="12" cy="12" r="11.1" fill="none" stroke="${ROSE}" stroke-width="1.8"/>`;
  const stroke = filled ? "#ffffff" : ROSE;
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24">${circle}<g transform="translate(6.6 6.6) scale(0.45)" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${glyph}</g></svg>`;
}

/**
 * The logo artwork without the empty part of its cream badge (the card is the same cream). The
 * box is the bounding box of everything that isn't badge cream, plus a margin, so nothing is cut
 * from the artwork.
 */
async function logoArtwork(source: string) {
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
  const pad = Math.round((right - left) * 0.03);
  const width = right - left + 1 + 2 * pad;
  const height = bottom - top + 1 + 2 * pad;
  const png = await sharp(source)
    .extract({ left: left - pad, top: top - pad, width, height })
    .png()
    .toBuffer();
  return { png, ratio: width / height };
}

/** Writes the slices to apps/web/public/brand/email/ and returns their paths and sizes for the log. */
export async function buildEmailSignature(root: string, source: string) {
  const logo = await logoArtwork(source);
  const logoWidth = LOGO_HEIGHT * logo.ratio;
  const centre = SPLIT / 2;
  const logoTop = (HEIGHT - LOGO_HEIGHT - TAGLINE_GAP) / 2;
  const rows = SIGNATURE_ROWS.map((row, i) => {
    const y = ROW_TOP + i * ROW_HEIGHT;
    return (
      icon(row.file, SPLIT + 8, y + 2, 22) +
      `<text x="${SPLIT + 36}" y="${y + 18}" font-family="Arial" font-size="13" fill="${BROWN}">${row.text}</text>`
    );
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH * SCALE}" height="${HEIGHT * SCALE}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
<rect x="1" y="1" width="${WIDTH - 2}" height="${HEIGHT - 2}" rx="8" fill="${CREAM}" stroke="${BROWN}" stroke-width="2"/>
<image href="data:image/png;base64,${logo.png.toString("base64")}" x="${centre - logoWidth / 2}" y="${logoTop}" width="${logoWidth}" height="${LOGO_HEIGHT}"/>
<text x="${centre}" y="${logoTop + LOGO_HEIGHT + TAGLINE_GAP}" text-anchor="middle" font-family="Courier New" font-weight="bold" font-style="italic" font-size="10" fill="${BROWN}">Your Cookie Moment</text>
<rect x="${SPLIT - 3}" y="14" width="2" height="${HEIGHT - 28}" fill="${ROSE}"/>
${rows}
</svg>`;
  const card = await sharp(Buffer.from(svg)).png().toBuffer();

  const slices: { file: string; left: number; top: number; width: number; height: number }[] = [
    { file: "card-logo", left: 0, top: 0, width: SPLIT, height: HEIGHT },
    ...SIGNATURE_ROWS.map((row, i) => {
      const top = i === 0 ? 0 : ROW_TOP + i * ROW_HEIGHT;
      const end = i === SIGNATURE_ROWS.length - 1 ? HEIGHT : ROW_TOP + (i + 1) * ROW_HEIGHT;
      return {
        file: `card-${row.file}`,
        left: SPLIT,
        top,
        width: WIDTH - SPLIT,
        height: end - top,
      };
    }),
  ];
  const written: string[] = [];
  for (const s of slices) {
    const out = path.join(root, `../web/public/brand/email/${s.file}.png`);
    await sharp(card)
      .extract({
        left: s.left * SCALE,
        top: s.top * SCALE,
        width: s.width * SCALE,
        height: s.height * SCALE,
      })
      .png()
      .toFile(out);
    written.push(`../web/public/brand/email/${s.file}.png ${s.width}x${s.height} (CSS px)`);
  }
  return written;
}
