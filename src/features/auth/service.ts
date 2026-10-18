import "server-only";
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { fail, ok, validationFailed, type ActionResult } from "@/lib/action-result";
import { adminCredentialsSchema } from "./schemas";

// Admin accounts for `pnpm admin:create` (scripts/create-admin.ts). There is no sign-up route.
// Passwords are hashed with Better Auth's own scrypt hasher, so sign-in can verify them.

const CREDENTIAL_PROVIDER = "credential";

export async function createAdmin(input: unknown): Promise<ActionResult<{ userId: string }>> {
  const parsed = adminCredentialsSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const { name, email, password } = parsed.data;

  const passwordHash = await hashPassword(password);
  const userId = randomUUID();
  try {
    await db.$transaction([
      db.user.create({
        data: { id: userId, name, email, emailVerified: true, role: "ADMIN" },
      }),
      db.account.create({
        data: {
          id: randomUUID(),
          accountId: userId,
          providerId: CREDENTIAL_PROVIDER,
          userId,
          password: passwordHash,
        },
      }),
    ]);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return fail("EMAIL_TAKEN", "An admin with this email already exists. Use --reset.");
    }
    throw error;
  }
  return ok({ userId });
}

/** Sets a new password and name, and signs the admin out everywhere. */
export async function resetAdmin(
  input: unknown,
): Promise<ActionResult<{ userId: string; revokedSessions: number }>> {
  const parsed = adminCredentialsSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const { name, email, password } = parsed.data;

  const user = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (!user)
    return fail("NOT_FOUND", "No admin has this email. Run without --reset to create one.");

  const passwordHash = await hashPassword(password);
  const [, , revoked] = await db.$transaction([
    db.user.update({ where: { id: user.id }, data: { name } }),
    db.account.upsert({
      where: {
        providerId_accountId: { providerId: CREDENTIAL_PROVIDER, accountId: user.id },
      },
      update: { password: passwordHash },
      create: {
        id: randomUUID(),
        accountId: user.id,
        providerId: CREDENTIAL_PROVIDER,
        userId: user.id,
        password: passwordHash,
      },
    }),
    db.session.deleteMany({ where: { userId: user.id } }),
  ]);
  return ok({ userId: user.id, revokedSessions: revoked.count });
}
