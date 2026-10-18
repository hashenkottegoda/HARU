// QA3: M1 edge cases derived from IMPLEMENTATION_PLAN M1 (settings: > 0, ≤ 100000, 2 dp;
// generic sign-in errors; sign-out), ARCH §9 (JSON-only sign-in, origin checks, CLI never
// prints the password) and CLAUDE.md security rules. Expected values are worked out by hand.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { signOut } from "@/features/auth/actions";
import { saveOvenRate } from "@/features/settings/actions";
import { getOvenRate } from "@/features/settings/queries";
import { createTestPrisma } from "../helpers/db";
import {
  ORIGIN,
  PASSWORD,
  newAdmin,
  nextTestIp,
  postSignIn,
  redirectTarget,
  signIn,
  useCookie,
} from "../helpers/auth";

vi.mock("next/headers", async () => (await import("../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), refresh: vi.fn() }));

const root = path.resolve(import.meta.dirname, "../..");
const prisma = createTestPrisma();
afterAll(() => prisma.$disconnect());

async function caught(run: () => Promise<unknown>): Promise<unknown> {
  return run().then(
    () => null,
    (e: unknown) => e,
  );
}

const hasSessionCookie = (response: Response) =>
  response.headers.getSetCookie().some((c) => c.includes("session_token"));

describe("oven rate boundaries through the real action (QA3)", () => {
  beforeEach(async () => {
    await prisma.setting.deleteMany();
    const admin = await newAdmin({ name: "Boundary Admin" });
    useCookie(await signIn(admin.email));
  });

  // Requirement: > 0, ≤ 100000, at most 2 dp. Stored at 4 dp (D-28).
  it.each([
    ["0.01", "0.0100"],
    ["100000", "100000.0000"],
    ["100000.00", "100000.0000"],
    ["99999.99", "99999.9900"],
    ["  150  ", "150.0000"],
    ["\t150.5\n", "150.5000"],
    ["0150", "150.0000"],
  ])("accepts %j and stores %s", async (input, stored) => {
    const result = await saveOvenRate({ ovenRate: input });
    expect(result).toEqual({ ok: true, data: { ovenRate: stored } });
    expect(await getOvenRate()).toBe(stored);
  });

  it.each([
    ["zero", "0"],
    ["zero cents", "0.00"],
    ["one cent over", "100000.01"],
    ["3 dp", "0.001"],
    ["3 dp at the top", "100000.001"],
    ["exponent", "1e2"],
    ["upper exponent", "1E2"],
    ["hex", "0x96"],
    ["plus sign", "+150"],
    ["negative zero", "-0"],
    ["full-width digits", "１５０"],
    ["Arabic-Indic digits", "١٥٠"],
    ["inner space", "1 50"],
    ["comma decimal", "150,50"],
    ["7 digits", "1000000"],
    ["very long", "1".repeat(10_000)],
    ["only whitespace", "   "],
    ["NaN", "NaN"],
  ])("rejects %s (%j) and keeps the old rate", async (_label, input) => {
    await saveOvenRate({ ovenRate: "160" });
    const result = await saveOvenRate({ ovenRate: input });
    expect(result).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await getOvenRate()).toBe("160.0000");
  });
});

describe("signOut action with a valid session (QA3)", () => {
  it("deletes that session row (the form then loads /login itself)", async () => {
    const { id, email } = await newAdmin();
    const cookie = await signIn(email);
    await signIn(email); // a second device stays signed in
    useCookie(cookie);
    // Since the M1 fixes, signOut returns and the client does a full page load to /login.
    await signOut();
    expect(await prisma.session.count({ where: { userId: id } })).toBe(1);
    // The same cookie no longer works for any action.
    const again = await caught(() => saveOvenRate({ ovenRate: "200" }));
    expect(redirectTarget(again)).toBe("/login");
  });
});

describe("sign-in endpoint robustness (QA3)", () => {
  it("answers a huge email with a client error, not a 500, and sets no cookie", async () => {
    const response = await postSignIn({ email: `${"a".repeat(10_000)}@haru.test`, password: "x" });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(hasSessionCookie(response)).toBe(false);
  });

  it("answers a 129-character password without echoing it or failing with 500", async () => {
    const { email } = await newAdmin();
    const secret = `qa3-${"p".repeat(125)}`;
    const response = await postSignIn({ email, password: secret });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(await response.text()).not.toContain(secret);
  });

  it("refuses wrong types in the body without a 500", async () => {
    for (const body of [
      { email: ["a@haru.test"], password: PASSWORD },
      { email: 1, password: 2 },
    ]) {
      const response = await postSignIn(body);
      expect(response.status, JSON.stringify(body)).toBeGreaterThanOrEqual(400);
      expect(response.status, JSON.stringify(body)).toBeLessThan(500);
    }
  });

  it.each([
    ["application/x-www-form-urlencoded", (email: string) => `email=${email}&password=${PASSWORD}`],
    ["text/plain", (email: string) => JSON.stringify({ email, password: PASSWORD })],
    [
      "multipart/form-data; boundary=x",
      (email: string) =>
        `--x\r\nContent-Disposition: form-data; name="email"\r\n\r\n${email}\r\n--x--`,
    ],
  ])("never signs in from a %s body (a cross-site form can send it)", async (type, body) => {
    const { id, email } = await newAdmin();
    const response = await authPost(
      new Request(`${ORIGIN}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "content-type": type, origin: ORIGIN, "x-forwarded-for": nextTestIp() },
        body: body(email),
      }),
    );
    expect(response.status).not.toBe(200);
    expect(hasSessionCookie(response)).toBe(false);
    expect(await prisma.session.count({ where: { userId: id } })).toBe(0);
  });

  it.each([
    ["from another origin", { origin: "https://evil.example" }],
    ["with no Origin or Referer header", {}],
    ["with a null Origin (sandboxed iframe)", { origin: "null" }],
  ])("never signs in from a form-encoded body %s (login CSRF)", async (_label, extra) => {
    const { id, email } = await newAdmin();
    const response = await authPost(
      new Request(`${ORIGIN}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "x-forwarded-for": nextTestIp(),
          ...extra,
        },
        body: `email=${encodeURIComponent(email)}&password=${encodeURIComponent(PASSWORD)}`,
      }),
    );
    expect(response.status).not.toBe(200);
    expect(hasSessionCookie(response)).toBe(false);
    expect(await prisma.session.count({ where: { userId: id } })).toBe(0);
  });

  // The login form picks its message from the status (429 → limit, ≥ 500 → "unavailable",
  // otherwise the generic message). A disabled account must look exactly like a wrong password.
  it("answers a disabled admin with the same status as a wrong password", async () => {
    const wrong = await newAdmin();
    const wrongResponse = await postSignIn({ email: wrong.email, password: "not the password!" });
    const disabled = await newAdmin();
    await prisma.user.update({ where: { id: disabled.id }, data: { disabledAt: new Date() } });
    const disabledResponse = await postSignIn({ email: disabled.email, password: PASSWORD });
    expect(disabledResponse.status).toBe(wrongResponse.status);
  });

  it("refuses an off-site callbackURL in the sign-in body", async () => {
    const { email } = await newAdmin();
    const response = await postSignIn({
      email,
      password: PASSWORD,
      callbackURL: "https://evil.example/",
    });
    expect(response.headers.get("location") ?? "").not.toContain("evil.example");
    expect(await response.text()).not.toContain("evil.example");
  });

  it("does not forward the sign-in path with a trailing slash or different case", async () => {
    for (const p of [
      "/api/auth/sign-in/email/",
      "/api/auth/SIGN-IN/email",
      "/api/auth//sign-in/email",
    ]) {
      const { email } = await newAdmin();
      const response = await postSignIn({ email, password: PASSWORD }, { path: p });
      expect(hasSessionCookie(response), p).toBe(false);
    }
  });
});

function cli(input: string, args: string[] = [], env: NodeJS.ProcessEnv = process.env) {
  const result = spawnSync("pnpm", ["-s", "admin:create", ...args], {
    cwd: root,
    env,
    input,
    encoding: "utf8",
    timeout: 60_000,
  });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

describe("pnpm admin:create edge cases (QA3)", () => {
  it("accepts Windows (CRLF) line endings and lower-cases the email", async () => {
    const secret = "crlf passphrase 123";
    const { code, out } = cli(`CRLF Admin\r\n  CRLF@HARU.Test \r\n${secret}\r\n${secret}\r\n`);
    expect(out).not.toContain(secret);
    expect(code).toBe(0);
    const user = await prisma.user.findUnique({ where: { email: "crlf@haru.test" } });
    expect(user?.name).toBe("CRLF Admin");
    expect((await postSignIn({ email: "crlf@haru.test", password: secret })).status).toBe(200);
  });

  it("fails cleanly on empty input and creates nothing", async () => {
    const before = await prisma.user.count();
    const { code, out } = cli("");
    expect(code).toBe(1);
    expect(out).toMatch(/✘/);
    expect(await prisma.user.count()).toBe(before);
  });

  it("refuses a name over 100 characters", async () => {
    const { code, out } = cli(`${"N".repeat(101)}\nlongname@haru.test\n${PASSWORD}\n${PASSWORD}\n`);
    expect(code).toBe(1);
    expect(out).toMatch(/Name is too long/);
    expect(await prisma.user.count({ where: { email: "longname@haru.test" } })).toBe(0);
  });

  it("accepts exactly 12 and 128 characters, refuses 11 and 129", async () => {
    const cases: [number, number][] = [
      [11, 1],
      [12, 0],
      [128, 0],
      [129, 1],
    ];
    for (const [length, expected] of cases) {
      const secret = "k".repeat(length);
      const email = `len${length}@haru.test`;
      const { code, out } = cli(`Len\n${email}\n${secret}\n${secret}\n`);
      expect(code, `${length} chars`).toBe(expected);
      expect(out, `${length} chars`).not.toContain(secret);
    }
  });

  it("never prints the password when validation fails on another field", () => {
    const secret = "visible-if-leaked-123";
    const { code, out } = cli(`Bad Email\nnot-an-email\n${secret}\n${secret}\n`);
    expect(code).toBe(1);
    expect(out).not.toContain(secret);
  });

  it("does not print the connection string or password when the database is unreachable", () => {
    const fakePassword = "qa3-db-pw-should-not-print";
    const env = {
      ...process.env,
      DATABASE_URL: `postgresql://haru:${fakePassword}@127.0.0.1:1/haru_test`,
    };
    const secret = "unreachable passphrase";
    const { code, out } = cli(`X\nunreachable@haru.test\n${secret}\n${secret}\n`, [], env);
    expect(code).toBe(1);
    expect(out).not.toContain(fakePassword);
    expect(out).not.toContain(secret);
  });
});
