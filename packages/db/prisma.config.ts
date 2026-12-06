import path from "node:path";
import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// The repo has one .env, at its root (docs/STRUCTURE_AND_STACK.md). Variables already set in the
// environment (CI, Docker) win over the file.
config({ path: path.resolve(import.meta.dirname, "../../.env"), quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Optional so `prisma generate` works without a database (e.g. on a fresh clone).
    url: process.env["DATABASE_URL"],
  },
});
