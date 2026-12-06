import "server-only";
import { createPrismaClient, type PrismaClient } from "@haru/db";
import { getEnv } from "@/lib/env";

// One PrismaClient per server process, created on first use (so `next build` needs no database).
// In development, hot reload would otherwise open a new connection pool on every change.
// Only features/*/queries.ts and features/*/service.ts import this (lint-enforced).
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export function getDb(): PrismaClient {
  if (!globalForPrisma.prisma) {
    // A small pool: the public site shares one Postgres with the admin on a small server.
    globalForPrisma.prisma = createPrismaClient(getEnv().DATABASE_URL, { max: 5 });
  }
  return globalForPrisma.prisma;
}
