// Security review (M1): sign-in through the real route handler and haru_test (ARCH §9, D-24,
// D-25). Runs in the integration project: `pnpm test:integration`.
//
// 1. Disabled-account oracle. A disabled admin with the RIGHT password must get exactly the
//    same answer as a wrong password. Better Auth verifies the password first and only then
//    calls the session-create hook; when that hook returns false it answers
//    401 FAILED_TO_CREATE_SESSION ("Failed to create session") instead of
//    401 INVALID_EMAIL_OR_PASSWORD, which confirms the password of a disabled account.
//    Expected to FAIL until src/lib/auth/auth.ts throws the generic error from the hook.
// 2. Cross-site login CSRF: a form post from another site (urlencoded is accepted by Better
//    Auth's sign-in endpoint) is refused even without a cookie.
// 3. The per-account limit can't be dodged with email case variants and rotating IPs.
import { afterAll, describe, expect, it } from "vitest";
import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { SIGN_IN_ACCOUNT_LIMIT } from "@/lib/auth/auth";
import { createTestPrisma } from "../../helpers/db";
import { ORIGIN, PASSWORD, newAdmin, nextTestIp, postSignIn } from "../../helpers/auth";

const prisma = createTestPrisma();
afterAll(() => prisma.$disconnect());

const hasSessionCookie = (response: Response) =>
  response.headers.getSetCookie().some((c) => c.includes("session_token"));

describe("disabled admin (security)", () => {
  it("gets the same status and body as a wrong password, even with the right password", async () => {
    const { id, email } = await newAdmin();
    await prisma.user.update({ where: { id }, data: { disabledAt: new Date() } });

    const wrong = await postSignIn({ email, password: "definitely not the password" });
    const right = await postSignIn({ email, password: PASSWORD });

    expect(right.status).toBe(wrong.status);
    expect(await right.json()).toEqual(await wrong.json());
    expect(hasSessionCookie(right)).toBe(false);
  });
});

describe("cross-site sign-in (security)", () => {
  async function crossSiteForm(email: string, headers: Record<string, string>) {
    return authPost(
      new Request(`${ORIGIN}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "x-forwarded-for": nextTestIp(),
          ...headers,
        },
        body: new URLSearchParams({ email, password: PASSWORD }).toString(),
      }),
    );
  }

  it.each([
    ["an evil Origin", { origin: "https://evil.example" }],
    ["an evil Referer", { referer: "https://evil.example/page" }],
    [
      "Fetch Metadata of a cross-site navigation",
      {
        "sec-fetch-site": "cross-site",
        "sec-fetch-mode": "navigate",
        "sec-fetch-dest": "document",
      },
    ],
    ["Origin: null", { origin: "null", "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors" }],
  ])("refuses a form post with %s and no cookie", async (_label, headers) => {
    const { id, email } = await newAdmin();
    const response = await crossSiteForm(email, headers);
    // 415 since the route accepts JSON only (M1 fix); Better Auth's origin check answers 403.
    expect([403, 415]).toContain(response.status);
    expect(hasSessionCookie(response)).toBe(false);
    expect(await prisma.session.count({ where: { userId: id } })).toBe(0);
  });
});

describe("per-account limit (security)", () => {
  it("counts upper/lower-case variants of one email together, whatever IP is claimed", async () => {
    const { email } = await newAdmin();
    const variants = [email, email.toUpperCase(), email.charAt(0).toUpperCase() + email.slice(1)];
    for (let i = 0; i < SIGN_IN_ACCOUNT_LIMIT.max; i += 1) {
      const response = await postSignIn({
        email: variants[i % variants.length],
        password: `wrong password ${i}`,
      });
      expect(response.status).toBe(401);
    }
    // The right password, in yet another case, from a fresh IP: still blocked.
    const blocked = await postSignIn({ email: email.toUpperCase(), password: PASSWORD });
    expect(blocked.status).toBe(429);
    expect(hasSessionCookie(blocked)).toBe(false);
  });

  it("never verifies a password for a padded email (so padding can't open a fresh bucket)", async () => {
    const { id, email } = await newAdmin();
    for (const padded of [` ${email}`, `${email} `, `\t${email}`]) {
      const response = await postSignIn({ email: padded, password: PASSWORD });
      expect(response.ok, JSON.stringify(padded)).toBe(false);
      expect(hasSessionCookie(response)).toBe(false);
    }
    expect(await prisma.session.count({ where: { userId: id } })).toBe(0);
  });
});
