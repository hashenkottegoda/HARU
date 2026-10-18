// Security review (M0): integration tests must never write to the development database
// (ARCH §8.1, D-17). tests/helpers/db.ts guards the *test* Prisma client, but feature services
// use `db` from @/lib/db, which reads DATABASE_URL (the dev DB from .env). Nothing in the
// integration setup points DATABASE_URL at DATABASE_URL_TEST inside the test workers, so from
// M2 on every service integration test would write to `haru` while truncating `haru_test`.
//
// Fixed: tests/integration/setup-file.ts points DATABASE_URL at the guarded DATABASE_URL_TEST.
// No database connection is made.
import { describe, expect, it } from "vitest";
import { getEnv } from "@/lib/env";
import { assertTestDatabaseUrl } from "../../helpers/test-database";

describe("database used by @/lib/db during integration tests", () => {
  it("is the guarded _test database", () => {
    expect(() => assertTestDatabaseUrl(getEnv().DATABASE_URL)).not.toThrow();
  });
});
