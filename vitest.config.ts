import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const alias = {
  "@": path.resolve(import.meta.dirname, "src"),
  // `server-only` throws outside the React Server bundle; tests run server code directly.
  "server-only": path.resolve(import.meta.dirname, "tests/helpers/empty-module.ts"),
};

export default defineConfig({
  plugins: [react()],
  resolve: { alias },
  test: {
    // ARCHITECTURE §8.1: ≥ 95 % lines and branches on lib/ and the pure *.calc.ts files.
    // db.ts and lib/auth/ need a database, so the integration suite covers them instead.
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts", "src/**/*.calc.ts"],
      exclude: ["src/lib/db.ts", "src/lib/auth/**", "src/**/*.test.ts"],
      reporter: ["text-summary", "text"],
      thresholds: {
        "src/lib/**/*.ts": { lines: 95, branches: 95 },
        "src/**/*.calc.ts": { lines: 95, branches: 95 },
      },
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: [
            "src/**/*.test.{ts,tsx}",
            "scripts/**/*.test.ts",
            "tests/unit/**/*.test.{ts,tsx}",
            "tests/helpers/**/*.test.ts",
          ],
          setupFiles: ["tests/helpers/setup-unit.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          environment: "node",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: ["tests/integration/global-setup.ts"],
          setupFiles: ["tests/integration/setup-file.ts"],
          // One shared database: run files one at a time.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
