// M1 required test: requireAdmin with no session, a valid session and a disabled user
// (ARCHITECTURE §9). Also expired, tampered and signed-out sessions.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { endCurrentSession, getAdmin, requireAdmin } from "@/lib/auth/guard";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin, redirectTarget, signIn, useCookie } from "../../helpers/auth";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());

const prisma = createTestPrisma();
afterAll(() => prisma.$disconnect());

async function expectRedirectToLogin(run: () => Promise<unknown>) {
  const error = await run().then(
    () => null,
    (e: unknown) => e,
  );
  expect(redirectTarget(error)).toBe("/login");
}

describe("requireAdmin", () => {
  beforeEach(() => useCookie(null));

  it("redirects to /login without a session cookie", async () => {
    await expectRedirectToLogin(() => requireAdmin());
    expect(await getAdmin()).toBeNull();
  });

  it("returns the admin for a valid session, with no secrets in it", async () => {
    const { id, email } = await newAdmin({ name: "Hashini" });
    useCookie(await signIn(email));
    const admin = await requireAdmin();
    expect(admin).toEqual({ id, name: "Hashini", email });
  });

  it("rejects a disabled admin who still holds a valid session", async () => {
    const { id, email } = await newAdmin();
    useCookie(await signIn(email));
    await prisma.user.update({ where: { id }, data: { disabledAt: new Date() } });
    await expectRedirectToLogin(() => requireAdmin());
    expect(await getAdmin()).toBeNull();
  });

  it("rejects an expired session", async () => {
    const { id, email } = await newAdmin();
    useCookie(await signIn(email));
    await prisma.session.updateMany({
      where: { userId: id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expectRedirectToLogin(() => requireAdmin());
  });

  it("rejects a forged or tampered session cookie", async () => {
    const { email } = await newAdmin();
    const cookie = await signIn(email);
    const [name, value = ""] = cookie.split("=");
    useCookie(`${name}=${value.slice(0, -4)}AAAA`);
    await expectRedirectToLogin(() => requireAdmin());
    useCookie("better-auth.session_token=not-a-real-token");
    await expectRedirectToLogin(() => requireAdmin());
  });

  it("rejects the session after its row is deleted (signed out elsewhere)", async () => {
    const { id, email } = await newAdmin();
    useCookie(await signIn(email));
    await prisma.session.deleteMany({ where: { userId: id } });
    await expectRedirectToLogin(() => requireAdmin());
  });
});

describe("endCurrentSession (sign out)", () => {
  it("deletes only the current session row", async () => {
    const { id, email } = await newAdmin();
    const first = await signIn(email);
    await signIn(email);
    expect(await prisma.session.count({ where: { userId: id } })).toBe(2);

    useCookie(first);
    await endCurrentSession();
    expect(await prisma.session.count({ where: { userId: id } })).toBe(1);
    await expectRedirectToLogin(() => requireAdmin());
  });
});
