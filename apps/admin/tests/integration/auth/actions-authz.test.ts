// M1 acceptance: calling any Server Action without a session is refused on the server, even
// when proxy.ts is bypassed, because the action is called directly here. Table-driven over
// every exported function of every src/features/*/actions.ts, so new actions join automatically.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin, redirectTarget, signIn, useCookie } from "../../helpers/auth";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), refresh: vi.fn() }));

const modules = import.meta.glob<Record<string, unknown>>("/src/features/*/actions.ts", {
  eager: true,
});
const actions = Object.entries(modules).flatMap(([file, exports]) =>
  Object.entries(exports)
    .filter((entry): entry is [string, (...args: unknown[]) => Promise<unknown>] => {
      return typeof entry[1] === "function";
    })
    .map(([name, fn]) => ({ id: `${file.replace("/src/features/", "")} → ${name}`, fn })),
);

// Inputs that would succeed if authorization were skipped.
const VALID_INPUT: Record<string, unknown> = {
  saveOvenRate: { ovenRate: "175" },
};

const prisma = createTestPrisma();
afterAll(() => prisma.$disconnect());

async function rejection(run: () => Promise<unknown>): Promise<unknown> {
  return run().then(
    () => null,
    (e: unknown) => e,
  );
}

describe("every Server Action requires an admin", () => {
  beforeEach(() => useCookie(null));

  it("finds the actions to check", () => {
    const ids = actions.map((a) => a.id);
    expect(ids).toContain("auth/actions.ts → signOut");
    expect(ids).toContain("settings/actions.ts → saveOvenRate");
    for (const name of [
      "createIngredient",
      "updateIngredient",
      "archiveIngredient",
      "addPurchaseOption",
      "updatePurchaseOption",
      "archivePurchaseOption",
      "recordPurchase",
      "reversePurchase",
      "recordStockChange",
    ]) {
      expect(ids).toContain(`inventory/actions.ts → ${name}`);
    }
    for (const name of [
      "createCookieType",
      "saveRecipeVersion",
      "updateCookieType",
      "archiveCookieType",
      "archiveRecipeVersion",
      "uploadCookieTypeImage",
      "removeCookieTypeImage",
    ]) {
      expect(ids).toContain(`recipes/actions.ts → ${name}`);
    }
    expect(ids).toContain("calculator/actions.ts → saveCalculation");
    expect(ids).toContain("calculator/actions.ts → archiveCalculation");
    for (const name of [
      "createBakingDraft",
      "updateBakingDraft",
      "cancelBakingDraft",
      "confirmBakingSession",
      "reverseBakingSession",
      "duplicateBakingSession",
    ]) {
      expect(ids).toContain(`baking/actions.ts → ${name}`);
    }
  });

  it.each(actions)("$id redirects to /login without a session", async ({ fn }) => {
    const name = fn.name;
    const error = await rejection(() => fn(VALID_INPUT[name] ?? {}));
    expect(redirectTarget(error)).toBe("/login");
  });

  it.each(actions)("$id redirects to /login with a forged session cookie", async ({ fn }) => {
    useCookie("better-auth.session_token=forged.signature");
    const error = await rejection(() => fn(VALID_INPUT[fn.name] ?? {}));
    expect(redirectTarget(error)).toBe("/login");
  });

  it.each(actions)("$id redirects to /login for a disabled admin's session", async ({ fn }) => {
    const { id, email } = await newAdmin();
    useCookie(await signIn(email));
    await prisma.user.update({ where: { id }, data: { disabledAt: new Date() } });
    const error = await rejection(() => fn(VALID_INPUT[fn.name] ?? {}));
    expect(redirectTarget(error)).toBe("/login");
  });

  it("writes nothing when refused", async () => {
    const before = await prisma.setting.count();
    await rejection(async () => {
      const { saveOvenRate } = await import("@/features/settings/actions");
      return saveOvenRate({ ovenRate: "999" });
    });
    expect(await prisma.setting.count()).toBe(before);
  });
});
