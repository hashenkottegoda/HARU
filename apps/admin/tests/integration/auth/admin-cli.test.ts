// `pnpm admin:create`: creates admins (no sign-up route exists), enforces the 12-character
// minimum, resets passwords and revokes sessions, and never prints the password.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createAdmin, resetAdmin } from "@/features/auth/service";
import { createTestPrisma } from "../../helpers/db";
import { PASSWORD, postSignIn, signIn } from "../../helpers/auth";

const root = path.resolve(import.meta.dirname, "../../..");
const prisma = createTestPrisma();
afterAll(() => prisma.$disconnect());

function cli(lines: string[], ...args: string[]) {
  const result = spawnSync("pnpm", ["-s", "admin:create", ...args], {
    cwd: root,
    // process.env already points DATABASE_URL at haru_test (setup-file.ts).
    env: process.env,
    input: `${lines.join("\n")}\n`,
    encoding: "utf8",
    timeout: 60_000,
  });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

describe("createAdmin / resetAdmin", () => {
  it("creates an admin with a lower-cased email who can sign in", async () => {
    const result = await createAdmin({
      name: "  Owner  ",
      email: "  Owner@HARU.test ",
      password: PASSWORD,
    });
    expect(result.ok).toBe(true);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: "owner@haru.test" } });
    expect(user).toMatchObject({ name: "Owner", role: "ADMIN", disabledAt: null });
    const account = await prisma.account.findFirstOrThrow({ where: { userId: user.id } });
    expect(account.providerId).toBe("credential");
    expect(account.password).not.toContain(PASSWORD);
    expect((await postSignIn({ email: "owner@haru.test", password: PASSWORD })).status).toBe(200);
  });

  it("refuses a duplicate email in any case", async () => {
    await createAdmin({ name: "A", email: "dupe@haru.test", password: PASSWORD });
    const again = await createAdmin({ name: "B", email: "DUPE@haru.test", password: PASSWORD });
    expect(again).toMatchObject({ ok: false, code: "EMAIL_TAKEN" });
    expect(await prisma.user.count({ where: { email: "dupe@haru.test" } })).toBe(1);
  });

  it.each([
    ["an 11-character password", { name: "A", email: "a@haru.test", password: "elevenchars" }],
    ["a missing name", { name: " ", email: "b@haru.test", password: PASSWORD }],
    ["an invalid email", { name: "A", email: "not-an-email", password: PASSWORD }],
    ["a 129-character password", { name: "A", email: "c@haru.test", password: "x".repeat(129) }],
  ])("rejects %s", async (_label, input) => {
    expect(await createAdmin(input)).toMatchObject({ ok: false, code: "VALIDATION" });
  });

  it("resets the password and signs the admin out everywhere", async () => {
    const { ok } = await createAdmin({ name: "R", email: "reset@haru.test", password: PASSWORD });
    expect(ok).toBe(true);
    await signIn("reset@haru.test");
    await signIn("reset@haru.test");

    const newPassword = "a brand new passphrase";
    const result = await resetAdmin({
      name: "Reset",
      email: "reset@haru.test",
      password: newPassword,
    });
    expect(result).toMatchObject({ ok: true, data: { revokedSessions: 2 } });
    expect((await postSignIn({ email: "reset@haru.test", password: PASSWORD })).status).toBe(401);
    expect((await postSignIn({ email: "reset@haru.test", password: newPassword })).status).toBe(
      200,
    );
  });

  it("refuses to reset an unknown admin", async () => {
    const result = await resetAdmin({ name: "X", email: "ghost@haru.test", password: PASSWORD });
    expect(result).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });
});

describe("pnpm admin:create", () => {
  it("creates an admin from piped input without printing the password", () => {
    const secret = "cli-s3cr3t-passphrase";
    const { code, out } = cli(["CLI Admin", "cli@haru.test", secret, secret]);
    expect(out).toContain("✔ Created the admin cli@haru.test");
    expect(out).not.toContain(secret);
    expect(code).toBe(0);
  });

  it("refuses mismatched passwords and creates nothing", async () => {
    const { code, out } = cli(["X", "mismatch@haru.test", "first passphrase", "other passphrase"]);
    expect(code).toBe(1);
    expect(out).toMatch(/don't match/);
    expect(await prisma.user.count({ where: { email: "mismatch@haru.test" } })).toBe(0);
  });

  it("explains the minimum length", () => {
    const { code, out } = cli(["X", "short@haru.test", "short", "short"]);
    expect(code).toBe(1);
    expect(out).toMatch(/at least 12 characters/);
  });

  it("needs --reset to change an existing admin", async () => {
    const first = cli(["Twice", "twice@haru.test", PASSWORD, PASSWORD]);
    expect(first.code).toBe(0);
    const again = cli(["Twice", "twice@haru.test", PASSWORD, PASSWORD]);
    expect(again.code).toBe(1);
    expect(again.out).toMatch(/--reset/);
    const reset = cli(
      ["Twice", "twice@haru.test", "another passphrase", "another passphrase"],
      "--reset",
    );
    expect(reset.out).toMatch(/✔ Reset the admin twice@haru.test/);
    expect(reset.code).toBe(0);
  });
});
