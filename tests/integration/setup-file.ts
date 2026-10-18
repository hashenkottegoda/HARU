import { afterAll, beforeAll } from "vitest";
import { createTestPrisma, truncateAllTables } from "../helpers/db";

// Every integration test file starts from empty tables (ARCHITECTURE §8.1).
const prisma = createTestPrisma();

beforeAll(async () => {
  await truncateAllTables(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});
