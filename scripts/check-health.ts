// Basic application health check: `pnpm health` (add a URL to also check a running app,
// e.g. `pnpm health http://localhost:3000`). Exits non-zero if any check fails.
//
// This is a CLI rather than a public /api/health route because every route handler
// must require an admin (CLAUDE.md). Hosting may later need an endpoint (ARCH §10 D-16).
import "dotenv/config";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { parseEnv } from "@/lib/env";

type Check = { name: string; run: () => Promise<string> };

async function migrationsOnDisk(): Promise<string[]> {
  const dir = path.resolve(import.meta.dirname, "../prisma/migrations");
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
}

async function main() {
  const appUrl = process.argv[2];
  let prisma: PrismaClient | undefined;
  let databaseReachable = false;

  const checks: Check[] = [
    {
      name: "environment",
      run: async () => {
        const env = parseEnv(process.env);
        prisma = new PrismaClient({
          adapter: new PrismaPg({
            connectionString: env.DATABASE_URL,
            connectionTimeoutMillis: 5_000,
          }),
        });
        return `valid (NODE_ENV=${env.NODE_ENV})`;
      },
    },
    {
      name: "database",
      run: async () => {
        if (!prisma) throw new Error("skipped: environment is invalid");
        const [row] = await prisma.$queryRaw<{ name: string; version: string }[]>`
          SELECT current_database() AS name, current_setting('server_version') AS version`;
        databaseReachable = true;
        return `connected to "${row?.name}" (PostgreSQL ${row?.version})`;
      },
    },
    {
      name: "migrations",
      run: async () => {
        if (!prisma || !databaseReachable) throw new Error("skipped: database is unavailable");
        const applied = await prisma.$queryRaw<{ migration_name: string }[]>`
          SELECT migration_name FROM _prisma_migrations
          WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
        const appliedNames = new Set(applied.map((m) => m.migration_name));
        const pending = (await migrationsOnDisk()).filter((name) => !appliedNames.has(name));
        if (pending.length > 0) {
          throw new Error(
            `${pending.length} pending (${pending.join(", ")}). Run pnpm db:migrate.`,
          );
        }
        return `${appliedNames.size} applied, none pending`;
      },
    },
  ];

  if (appUrl) {
    checks.push({
      name: "app",
      run: async () => {
        const url = URL.canParse(appUrl) ? new URL(appUrl) : undefined;
        // The URL is echoed, so refuse one that carries credentials instead of printing them.
        if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
          throw new Error(
            "expected an http(s) URL without credentials, e.g. http://localhost:3000",
          );
        }
        const response = await fetch(url, {
          redirect: "manual",
          signal: AbortSignal.timeout(5_000),
        });
        if (response.status >= 500) throw new Error(`HTTP ${response.status}`);
        return `HTTP ${response.status} from ${url.origin}`;
      },
    });
  }

  let failed = 0;
  for (const check of checks) {
    try {
      console.log(`✔ ${check.name}: ${await check.run()}`);
    } catch (error) {
      failed++;
      console.log(`✘ ${check.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  await prisma?.$disconnect();
  process.exitCode = failed > 0 ? 1 : 0;
}

void main();
