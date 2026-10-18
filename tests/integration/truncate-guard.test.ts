// QA: M0 "Integration: smoke test ... refuses to run against a DB whose name doesn't end in
// _test". truncateAllTables re-checks the *connected* database name, so a URL trick cannot make
// it empty another database. Uses a throwaway database (never the dev DB) as the decoy.
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { createTestPrisma, testDatabaseUrl, truncateAllTables } from "../helpers/db";

const admin = createTestPrisma();
let decoy: PrismaClient | undefined;

beforeAll(async () => {
  await admin.$executeRaw`DROP DATABASE IF EXISTS haru_qa_decoy`;
  await admin.$executeRaw`CREATE DATABASE haru_qa_decoy`;
  const url = new URL(testDatabaseUrl());
  url.pathname = "/haru_qa_decoy";
  decoy = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString() }) });
  await decoy.$executeRaw`CREATE TABLE keep_me (id int)`;
  await decoy.$executeRaw`INSERT INTO keep_me VALUES (1)`;
});

afterAll(async () => {
  await decoy?.$disconnect();
  await admin.$executeRaw`DROP DATABASE IF EXISTS haru_qa_decoy WITH (FORCE)`;
  await admin.$disconnect();
});

describe("truncateAllTables", () => {
  it("refuses to truncate a database whose name does not end in _test", async () => {
    if (!decoy) throw new Error("decoy not created");
    await expect(truncateAllTables(decoy)).rejects.toThrow(/must end in "_test"/);
    const [row] = await decoy.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS count FROM keep_me`;
    expect(Number(row?.count)).toBe(1);
  });

  it("empties user tables in the test database", async () => {
    await admin.$executeRaw`CREATE TABLE IF NOT EXISTS qa_probe (id int)`;
    try {
      await admin.$executeRaw`INSERT INTO qa_probe VALUES (1), (2)`;
      await truncateAllTables(admin);
      const [row] = await admin.$queryRaw<
        { count: bigint }[]
      >`SELECT count(*) AS count FROM qa_probe`;
      expect(Number(row?.count)).toBe(0);
    } finally {
      await admin.$executeRaw`DROP TABLE IF EXISTS qa_probe`;
    }
  });
});
