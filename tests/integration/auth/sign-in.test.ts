// M1 acceptance: a wrong password shows a generic error, repeated failures are rate limited,
// no sign-up route exists, and the auth route handler exposes nothing but sign-in.
import { afterAll, describe, expect, it } from "vitest";
import { GET as authGet, POST as authPost } from "@/app/api/auth/[...all]/route";
import { SIGN_IN_ACCOUNT_LIMIT, SIGN_IN_IP_LIMIT, signInAttemptKey } from "@/lib/auth/auth";
import { createTestPrisma } from "../../helpers/db";
import { ORIGIN, PASSWORD, newAdmin, nextTestIp, postSignIn } from "../../helpers/auth";

const prisma = createTestPrisma();
afterAll(() => prisma.$disconnect());

describe("sign-in", () => {
  it("signs in with the right password and sets an httpOnly, SameSite=Lax session cookie", async () => {
    const { id, email } = await newAdmin();
    const response = await postSignIn({ email, password: PASSWORD });
    expect(response.status).toBe(200);
    const cookie = response.headers.getSetCookie().find((c) => c.includes("session_token"));
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Max-Age=604800/); // 7 days (ARCH §9)
    expect(await prisma.session.count({ where: { userId: id } })).toBe(1);
  });

  it("accepts the email in any case", async () => {
    const { email } = await newAdmin();
    const response = await postSignIn({ email: email.toUpperCase(), password: PASSWORD });
    expect(response.status).toBe(200);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const { email } = await newAdmin();
    const wrong = await postSignIn({ email, password: "not the password at all" });
    const unknown = await postSignIn({ email: "nobody@haru.test", password: PASSWORD });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
    expect(wrong.headers.getSetCookie().some((c) => c.includes("session_token"))).toBe(false);
  });

  it("never signs in a disabled admin, even with the right password", async () => {
    const { id, email } = await newAdmin();
    await prisma.user.update({ where: { id }, data: { disabledAt: new Date() } });
    const response = await postSignIn({ email, password: PASSWORD });
    expect(response.ok).toBe(false);
    expect(response.headers.getSetCookie().some((c) => c.includes("session_token"))).toBe(false);
    expect(await prisma.session.count({ where: { userId: id } })).toBe(0);
  });

  it("does not echo the password in any response", async () => {
    const { email } = await newAdmin();
    const secret = "pw-s3cr3t-never-echoed";
    const response = await postSignIn({ email, password: secret });
    expect(await response.text()).not.toContain(secret);
  });
});

describe("rate limiting", () => {
  it(`blocks one IP after ${SIGN_IN_IP_LIMIT.max} attempts in ${SIGN_IN_IP_LIMIT.window} s`, async () => {
    const ip = nextTestIp();
    const statuses: number[] = [];
    for (let i = 0; i <= SIGN_IN_IP_LIMIT.max; i++) {
      const { email } = await newAdmin();
      statuses.push((await postSignIn({ email, password: "wrong password!!" }, { ip })).status);
    }
    expect(statuses.slice(0, SIGN_IN_IP_LIMIT.max).every((s) => s === 401)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });

  it("blocks one account even when every attempt claims a different IP", async () => {
    const { email } = await newAdmin();
    const statuses: number[] = [];
    for (let i = 0; i < SIGN_IN_ACCOUNT_LIMIT.max; i++) {
      statuses.push((await postSignIn({ email, password: `wrong-${i}-password` })).status);
    }
    expect(statuses.every((s) => s === 401)).toBe(true);
    // The right password is refused too while the account is locked.
    const locked = await postSignIn({ email: email.toUpperCase(), password: PASSWORD });
    expect(locked.status).toBe(429);
    expect(locked.headers.getSetCookie().some((c) => c.includes("session_token"))).toBe(false);
  });

  it("counts parallel attempts exactly (no lost updates)", async () => {
    const { email } = await newAdmin();
    await Promise.all(
      Array.from({ length: 8 }, (_, i) => postSignIn({ email, password: `wrong-${i}-password` })),
    );
    const row = await prisma.signInAttempt.findUnique({ where: { key: signInAttemptKey(email) } });
    expect(row?.count).toBe(8);
  });

  it("clears an account's count after a successful sign-in", async () => {
    const { email } = await newAdmin();
    for (let i = 0; i < SIGN_IN_ACCOUNT_LIMIT.max - 1; i++) {
      await postSignIn({ email, password: `wrong-${i}-password` });
    }
    expect((await postSignIn({ email, password: PASSWORD })).status).toBe(200);
    expect((await postSignIn({ email, password: "wrong again!!" })).status).toBe(401);
    expect((await postSignIn({ email, password: PASSWORD })).status).toBe(200);
  });

  it("stores no email addresses in the limiter tables", async () => {
    const { email } = await newAdmin();
    await postSignIn({ email, password: "wrong password!!" });
    const keys = (await prisma.signInAttempt.findMany()).map((r) => r.key);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.some((k) => k.includes("@"))).toBe(false);
  });
});

describe("auth route handler surface", () => {
  it.each([
    "/api/auth/sign-up/email",
    "/api/auth/sign-out",
    "/api/auth/update-user",
    "/api/auth/change-password",
    "/api/auth/request-password-reset",
    "/api/auth/reset-password",
    "/api/auth/revoke-sessions",
    "/api/auth/delete-user",
  ])("answers 404 to POST %s", async (path) => {
    const response = await postSignIn(
      { email: "new@haru.test", password: PASSWORD, name: "New" },
      { path },
    );
    expect(response.status).toBe(404);
  });

  it("creates no user through the sign-up endpoint", async () => {
    await postSignIn(
      { email: "signup@haru.test", password: PASSWORD, name: "Sign Up" },
      { path: "/api/auth/sign-up/email" },
    );
    expect(await prisma.user.count({ where: { email: "signup@haru.test" } })).toBe(0);
  });

  it("answers 404 to every GET, including get-session", () => {
    expect(authGet().status).toBe(404);
  });

  it("rejects a sign-in POST from another origin", async () => {
    const { email } = await newAdmin();
    const response = await authPost(
      new Request(`${ORIGIN}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://evil.example",
          cookie: "better-auth.session_token=x",
          "x-forwarded-for": nextTestIp(),
        },
        body: JSON.stringify({ email, password: PASSWORD }),
      }),
    );
    expect(response.status).toBe(403);
  });
});
