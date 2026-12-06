import { afterAll, describe, expect, it } from "vitest";
import { assertTestDatabaseUrl } from "../helpers/test-database";
import { createTestPrisma, testDatabaseUrl, truncateAllTables } from "../helpers/db";

const prisma = createTestPrisma();

afterAll(async () => {
  await prisma.$disconnect();
});

describe("test database", () => {
  it("connects to haru_test", async () => {
    const [row] = await prisma.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    expect(row?.name).toBe("haru_test");
  });

  it("has every migration applied", async () => {
    const rows = await prisma.$queryRaw<{ migration_name: string; finished: boolean }[]>`
      SELECT migration_name, finished_at IS NOT NULL AS finished FROM _prisma_migrations`;
    expect(rows.map((r) => r.migration_name)).toContain("20261018010838_init");
    expect(rows.every((r) => r.finished)).toBe(true);
  });

  it("can truncate all tables without touching the migration history", async () => {
    await truncateAllTables(prisma);
    const [row] = await prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS count FROM _prisma_migrations`;
    expect(Number(row?.count)).toBeGreaterThan(0);
  });

  it("refuses to run against the development database", () => {
    // setup-file.ts points DATABASE_URL at haru_test, so build the dev URL from the test one.
    const dev = new URL(testDatabaseUrl());
    dev.pathname = "/haru";
    expect(() => assertTestDatabaseUrl(dev.toString())).toThrow(/must end in "_test"/);
  });

  it("points DATABASE_URL (used by @/lib/db) at the test database", () => {
    expect(process.env.DATABASE_URL).toBe(testDatabaseUrl());
  });
});
