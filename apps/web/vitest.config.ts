import path from "node:path";
import { defineConfig } from "vitest/config";

// Unit tests: pure code (*.calc.ts, lib/) and source checks. No database, no browser.
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // `server-only` throws outside the React Server bundle; tests run server code directly.
      "server-only": path.resolve(import.meta.dirname, "tests/helpers/empty-module.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}", "tests/unit/**/*.test.{ts,tsx}"],
    // The decision-making code must stay fully tested (docs/STRUCTURE_AND_STACK.md, "Testing").
    coverage: {
      provider: "v8",
      include: ["src/**/*.calc.ts", "src/lib/security-headers.ts"],
      reporter: ["text-summary"],
      thresholds: { lines: 95, branches: 95 },
    },
  },
});
