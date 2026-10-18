import "server-only";
import { db } from "@/lib/db";
import { DEFAULT_OVEN_RATE, OVEN_RATE_KEY } from "./schemas";

/** The current oven rate in Rs. per hour, as a 4 dp string. Baking snapshots it (M7). */
export async function getOvenRate(): Promise<string> {
  const row = await db.setting.findUnique({ where: { key: OVEN_RATE_KEY } });
  return row?.value ?? DEFAULT_OVEN_RATE;
}

export type OvenRateView = {
  value: string;
  updatedAt: string | null;
  updatedByName: string | null;
};

/** The oven rate with who changed it last, for the settings page. */
export async function getOvenRateView(): Promise<OvenRateView> {
  const row = await db.setting.findUnique({
    where: { key: OVEN_RATE_KEY },
    select: { value: true, updatedAt: true, updatedBy: { select: { name: true } } },
  });
  return {
    value: row?.value ?? DEFAULT_OVEN_RATE,
    updatedAt: row?.updatedAt.toISOString() ?? null,
    updatedByName: row?.updatedBy?.name ?? null,
  };
}
