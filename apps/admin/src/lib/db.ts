import "server-only";
import { createPrismaClient, type PrismaClient } from "@haru/db";
import { getDatabaseEnv } from "@/lib/env";

// One PrismaClient per server process. In development, hot reload would
// otherwise create a new client (and connection pool) on every change.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  return createPrismaClient(getDatabaseEnv().DATABASE_URL);
}

export const db = globalForPrisma.prisma ?? createClient();

if (getDatabaseEnv().NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
