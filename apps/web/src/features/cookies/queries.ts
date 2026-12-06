import "server-only";
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { findRepoRoot } from "@/lib/repo-root";
import { toCookieCard, type CookieCard } from "./cookies.calc";

// Reads for this feature. Only queries.ts (reads) and service.ts (writes, in transactions)
// touch the database. They return plain data; the shaping rules live in cookies.calc.ts.

/**
 * The cookie types the admin has set up: not archived and with a saved recipe, by name.
 * (The admin's `recipes` table. A dedicated "product" with a price and a "show on the site"
 * switch is a decision for the ordering work.)
 */
export async function listCookies(): Promise<CookieCard[]> {
  const rows = await getDb().recipe.findMany({
    where: { archivedAt: null, currentVersionId: { not: null } },
    select: { id: true, name: true, description: true, imagePath: true },
    orderBy: { name: "asc" },
  });
  return rows.map(toCookieCard);
}

/** The admin stores images as <uuid>.webp; any other name is refused before touching the disk. */
const STORED_IMAGE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

/** A listed cookie's photo as WebP bytes, or null when it has none (or it isn't listed). */
export async function readCookieImage(id: string): Promise<Buffer | null> {
  const row = await getDb().recipe.findFirst({
    where: { id, archivedAt: null, currentVersionId: { not: null } },
    select: { imagePath: true },
  });
  const name = row?.imagePath;
  if (!name || !STORED_IMAGE_NAME.test(name)) return null;

  const root = findRepoRoot(process.cwd());
  const folder = path.resolve(/*turbopackIgnore: true*/ root, getEnv().IMAGE_STORAGE_DIR);
  const file = path.join(/*turbopackIgnore: true*/ folder, "cookie-types", name);
  try {
    // Never follow a link to a file outside the folder.
    if (!(await lstat(file)).isFile()) return null;
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
