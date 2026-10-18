// Development sample data: `pnpm db:seed`. Never run against production.
// M1 seeds the oven rate setting; sample ingredients and recipes come in M11.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { DEFAULT_OVEN_RATE, OVEN_RATE_KEY } from "../src/features/settings/schemas";

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed: NODE_ENV is production.");
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    // Create only: re-seeding never overwrites a rate an admin has changed.
    await prisma.setting.upsert({
      where: { key: OVEN_RATE_KEY },
      update: {},
      create: { key: OVEN_RATE_KEY, value: DEFAULT_OVEN_RATE },
    });
    console.log(`Seeded ${OVEN_RATE_KEY} (kept the current value if it was already set).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
