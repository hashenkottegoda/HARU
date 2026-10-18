// M1 required test: the settings update validates and persists, and updated_by_id is set.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { saveOvenRate } from "@/features/settings/actions";
import { getOvenRate, getOvenRateView } from "@/features/settings/queries";
import { DEFAULT_OVEN_RATE, OVEN_RATE_KEY } from "@/features/settings/schemas";
import { createTestPrisma } from "../../helpers/db";
import { newAdmin, signIn, useCookie } from "../../helpers/auth";

vi.mock("next/headers", async () => (await import("../../helpers/auth")).mockNextHeaders());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prisma = createTestPrisma();
afterAll(() => prisma.$disconnect());

let admin: { id: string; email: string };

beforeEach(async () => {
  await prisma.setting.deleteMany();
  admin = await newAdmin({ name: "Rate Setter" });
  useCookie(await signIn(admin.email));
});

describe("oven rate setting", () => {
  it("falls back to the plan's Rs. 150/hour when no row exists", async () => {
    expect(await getOvenRate()).toBe(DEFAULT_OVEN_RATE);
    expect(DEFAULT_OVEN_RATE).toBe("150.0000");
  });

  it("saves a valid rate at 4 dp and records who changed it", async () => {
    const result = await saveOvenRate({ ovenRate: "175.5" });
    expect(result).toEqual({ ok: true, data: { ovenRate: "175.5000" } });

    const row = await prisma.setting.findUniqueOrThrow({ where: { key: OVEN_RATE_KEY } });
    expect(row.value).toBe("175.5000");
    expect(row.updatedById).toBe(admin.id);
    expect(await getOvenRate()).toBe("175.5000");
    expect(await getOvenRateView()).toMatchObject({
      value: "175.5000",
      updatedByName: "Rate Setter",
    });
  });

  it("updates the existing row and the editor on a second save", async () => {
    await saveOvenRate({ ovenRate: "160" });
    const other = await newAdmin({ name: "Second Admin" });
    useCookie(await signIn(other.email));
    await saveOvenRate({ ovenRate: "170.25" });

    const rows = await prisma.setting.findMany({ where: { key: OVEN_RATE_KEY } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ value: "170.2500", updatedById: other.id });
  });

  it.each([["0"], ["-5"], ["100000.01"], ["150.123"], ["1e3"], [""], ["abc"]])(
    "rejects %j and keeps the stored rate",
    async (ovenRate) => {
      await saveOvenRate({ ovenRate: "160" });
      const result = await saveOvenRate({ ovenRate });
      expect(result).toMatchObject({ ok: false, code: "VALIDATION" });
      expect(result.ok === false && result.fieldErrors?.ovenRate?.length).toBeGreaterThan(0);
      expect(await getOvenRate()).toBe("160.0000");
    },
  );

  it("ignores extra fields such as a client-sent updatedById", async () => {
    const other = await newAdmin();
    await saveOvenRate({ ovenRate: "180", updatedById: other.id, key: "something_else" });
    const row = await prisma.setting.findUniqueOrThrow({ where: { key: OVEN_RATE_KEY } });
    expect(row.updatedById).toBe(admin.id);
    expect(await prisma.setting.count()).toBe(1);
  });

  it.each([[null], [undefined], ["175"], [175], [{ ovenRate: 175 }]])(
    "rejects malformed input %j",
    async (input) => {
      const result = await saveOvenRate(input);
      expect(result).toMatchObject({ ok: false, code: "VALIDATION" });
    },
  );
});
