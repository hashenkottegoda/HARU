import { afterAll, beforeAll } from "vitest";
import { createTestPrisma, testDatabaseUrl, truncateAllTables } from "../helpers/db";

// Services under test use `db` from @/lib/db, which reads DATABASE_URL. Point it at the guarded
// test database before any test file imports it, so integration tests never write to the dev DB.
process.env.DATABASE_URL = testDatabaseUrl();

// Every integration test file starts from empty tables (ARCHITECTURE §8.1).
const prisma = createTestPrisma();

beforeAll(async () => {
  await truncateAllTables(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});
