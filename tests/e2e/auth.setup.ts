import { randomInt } from "node:crypto";
import { expect, test as setup } from "@playwright/test";
import { createTestPrisma, truncateAllTables } from "../helpers/db";
import { E2E_PASSWORD, SHARED_ADMIN, insertAdmin } from "./fixtures/admins";
import { ADMIN_STATE } from "./fixtures/paths";

setup("seed the e2e admin and save a signed-in state", async ({ request, baseURL }) => {
  const prisma = createTestPrisma();
  try {
    await truncateAllTables(prisma);
  } finally {
    await prisma.$disconnect();
  }
  await insertAdmin(SHARED_ADMIN);

  const response = await request.post("/api/auth/sign-in/email", {
    data: { email: SHARED_ADMIN.email, password: E2E_PASSWORD },
    headers: { origin: baseURL ?? "", "x-forwarded-for": `10.255.${randomInt(256)}.1` },
  });
  expect(response.status()).toBe(200);
  await request.storageState({ path: ADMIN_STATE });
});
