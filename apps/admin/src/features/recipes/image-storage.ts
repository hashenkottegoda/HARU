import "server-only";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { DomainError } from "@haru/domain/domain-error";
import { findRepoRoot } from "@/lib/repo-root";
import { IMAGE_MAX_BYTES, STORED_IMAGE_NAME, detectImageType } from "./image-type";

// Cookie type images on local disk (D-43): a private folder outside public/, served only through
// the signed-in route /api/cookie-types/[id]/image, and copied by scripts/backup.sh. Uploads are
// decoded and re-encoded as WebP, which drops metadata (GPS, camera) and anything hidden after
// the pixels, and are stored under a random name, never the uploaded one.

const MAX_SIDE = 1200;
/** About 40 megapixels: refuses "decompression bombs" before they are decoded. */
const MAX_INPUT_PIXELS = 40_000_000;

/** IMAGE_STORAGE_DIR (default storage/cookie-images); a relative path is from the repo root. */
function imageFolder(): string {
  const dir = process.env.IMAGE_STORAGE_DIR || "storage/cookie-images";
  const root = findRepoRoot(process.cwd());
  return path.join(path.resolve(/*turbopackIgnore: true*/ root, dir), "cookie-types");
}

function filePath(name: string): string {
  if (!STORED_IMAGE_NAME.test(name)) throw new Error("Not a stored image name.");
  return path.join(imageFolder(), name);
}

const invalidImage = (message: string) =>
  new DomainError("INVALID_IMAGE", message, { image: [message] });

/** Checks, re-encodes and saves an upload. Returns the stored file name. */
export async function storeImage(bytes: Uint8Array): Promise<string> {
  if (bytes.length === 0) throw invalidImage("Choose an image to upload.");
  if (bytes.length > IMAGE_MAX_BYTES) throw invalidImage("The image must be 2 MB or smaller.");
  if (!detectImageType(bytes)) throw invalidImage("Upload a JPG, PNG or WebP image.");

  let webp: Buffer;
  try {
    webp = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw invalidImage("This image couldn't be read. Try another file.");
  }

  const name = `${randomUUID()}.webp`;
  const target = filePath(name);
  await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  // Written to a temporary name first, so a half-written file is never served.
  const partial = `${target}.${randomUUID()}.partial`;
  await writeFile(partial, webp, { mode: 0o600 });
  await rename(partial, target);
  return name;
}

/** The stored image's bytes, or null when the file is missing or isn't a regular file. */
export async function readImage(name: string): Promise<Buffer | null> {
  const target = filePath(name);
  try {
    // Never follow a link (e.g. from a tampered backup) to a file outside the folder.
    if (!(await lstat(target)).isFile()) return null;
    return await readFile(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Deletes a stored image; a file that is already gone is fine. */
export async function deleteImage(name: string): Promise<void> {
  await rm(filePath(name), { force: true });
}
