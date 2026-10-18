import { randomBytes } from "node:crypto";
import { afterAll, beforeAll } from "vitest";
import { createTestPrisma, testDatabaseUrl, truncateAllTables } from "../helpers/db";

// Services under test use `db` from @/lib/db, which reads DATABASE_URL. Point it at the guarded
// test database before any test file imports it, so integration tests never write to the dev DB.
process.env.DATABASE_URL = testDatabaseUrl();
// Auth settings for tests only: a fresh secret per run (never a committed value), and the
// origin the tests send requests from (tests/helpers/auth.ts).
process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("base64");
process.env.BETTER_AUTH_URL = "http://localhost:3000";

// Every integration test file starts from empty tables (ARCHITECTURE §8.1).
const prisma = createTestPrisma();

beforeAll(async () => {
  await truncateAllTables(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});
