import "../../load-env";
import { execFileSync } from "node:child_process";
import { assertTestDatabaseUrl } from "../helpers/test-database";

// Brings haru_test up to date before the integration run. `migrate deploy` only applies
// pending migrations; it never drops data. Each test file truncates what it needs.
export default function setup() {
  const url = assertTestDatabaseUrl(process.env.DATABASE_URL_TEST);
  execFileSync("pnpm", ["--filter", "@haru/db", "run", "migrate:deploy"], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: "inherit",
  });
}
