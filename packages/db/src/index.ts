// @haru/db: the Prisma client generated from prisma/schema.prisma, shared by both apps.
// Import models, enums and the Prisma namespace from here: `import { Prisma } from "@haru/db"`.
// Each app keeps its own client instance in src/lib/db.ts (its own env checks and pool), made
// with createPrismaClient().
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

export * from "./generated/prisma/client";

/** Connection pool options passed to node-postgres, e.g. a short timeout for health checks. */
export type PoolOptions = { connectionTimeoutMillis?: number; max?: number };

/** A Prisma client for a Postgres URL, using the node-postgres driver adapter. */
export function createPrismaClient(connectionString: string, pool: PoolOptions = {}): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, ...pool }) });
}
