import { existsSync } from "node:fs";
import path from "node:path";

/**
 * The monorepo root: the nearest folder at or above `start` that holds pnpm-workspace.yaml.
 * Relative paths in .env (IMAGE_STORAGE_DIR) mean "from the repo root", the same as for
 * scripts/backup.sh, whichever folder the app or a test runs from. Falls back to `start`.
 */
export function findRepoRoot(start: string): string {
  let dir = path.resolve(/*turbopackIgnore: true*/ start);
  for (;;) {
    if (existsSync(path.join(/*turbopackIgnore: true*/ dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(/*turbopackIgnore: true*/ start);
    dir = parent;
  }
}
