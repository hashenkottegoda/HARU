// Admins for e2e tests, written straight into the guarded haru_test database (the e2e server
// runs against it; see playwright.config.ts). Mirrors src/features/auth/service.ts createAdmin,
// which can't be imported here because it is server-only.
import { randomInt, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { Page } from "@playwright/test";
import { createTestPrisma } from "../../helpers/db";
import { waitForHydration } from "../helpers";

export const E2E_PASSWORD = "e2e correct horse battery";
export const SHARED_ADMIN = { name: "E2E Admin", email: "e2e-admin@haru.test" };

export async function insertAdmin(admin: { name: string; email: string }): Promise<void> {
  const prisma = createTestPrisma();
  try {
    const id = randomUUID();
    await prisma.$transaction([
      prisma.user.create({
        data: { id, name: admin.name, email: admin.email, emailVerified: true },
      }),
      prisma.account.create({
        data: {
          id: randomUUID(),
          accountId: id,
          providerId: "credential",
          userId: id,
          password: await hashPassword(E2E_PASSWORD),
        },
      }),
    ]);
  } finally {
    await prisma.$disconnect();
  }
}

/** A fresh admin per test, so per-account sign-in limits never couple tests. */
export async function newE2EAdmin(name = "Journey Admin") {
  const admin = { name, email: `e2e-${randomUUID()}@haru.test` };
  await insertAdmin(admin);
  return admin;
}

/**
 * All test traffic comes from 127.0.0.1, and Better Auth limits sign-in per client IP. Each
 * test claims its own address so parallel projects don't trip the limit for one another.
 */
export async function useOwnClientIp(page: Page) {
  const ip = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": ip });
}

export async function signInThroughForm(page: Page, email: string, password = E2E_PASSWORD) {
  await waitForHydration(page.getByRole("button", { name: "Sign in" }));
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}
