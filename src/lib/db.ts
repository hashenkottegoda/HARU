import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getDatabaseEnv } from "@/lib/env";

// One PrismaClient per server process. In development, hot reload would
// otherwise create a new client (and connection pool) on every change.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  const adapter = new PrismaPg({ connectionString: getDatabaseEnv().DATABASE_URL });
  return new PrismaClient({ adapter });
}

export const db = globalForPrisma.prisma ?? createClient();

if (getDatabaseEnv().NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
