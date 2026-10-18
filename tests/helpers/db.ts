import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { assertTestDatabaseUrl } from "./test-database";

export function testDatabaseUrl(): string {
  return assertTestDatabaseUrl(process.env.DATABASE_URL_TEST);
}

/** A Prisma client bound to the guarded test database. Disconnect it in afterAll. */
export function createTestPrisma(): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: testDatabaseUrl() }) });
}

/** Empties every table except the migration history. Call before each test file. */
export async function truncateAllTables(prisma: PrismaClient): Promise<void> {
  const [{ name } = { name: "" }] = await prisma.$queryRaw<{ name: string }[]>`
    SELECT current_database() AS name`;
  assertTestDatabaseUrl(`postgresql://localhost/${name}`);

  // Static SQL: table names are read and quoted (%I) inside Postgres, nothing is interpolated.
  await prisma.$executeRaw`
    DO $$
    DECLARE stmt text;
    BEGIN
      SELECT 'TRUNCATE TABLE ' || string_agg(format('%I.%I', schemaname, tablename), ', ')
             || ' RESTART IDENTITY CASCADE'
        INTO stmt
        FROM pg_tables
       WHERE schemaname = 'public' AND tablename <> '_prisma_migrations';
      IF stmt IS NOT NULL THEN
        EXECUTE stmt;
      END IF;
    END
    $$;`;
}
