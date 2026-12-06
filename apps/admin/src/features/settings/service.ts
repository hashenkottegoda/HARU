import "server-only";
import { db } from "@/lib/db";
import { ok, type ActionResult } from "@haru/domain/action-result";
import { OVEN_RATE_KEY, toStoredRate, type OvenRateInput } from "./schemas";

/**
 * Saves a new oven rate (already validated by ovenRateSchema). Only sessions created after
 * this use it: each baking session snapshots the rate when it is created (M7).
 */
export async function updateOvenRate(
  input: OvenRateInput,
  adminId: string,
): Promise<ActionResult<{ ovenRate: string }>> {
  const value = toStoredRate(input.ovenRate);
  await db.setting.upsert({
    where: { key: OVEN_RATE_KEY },
    update: { value, updatedById: adminId },
    create: { key: OVEN_RATE_KEY, value, updatedById: adminId },
  });
  return ok({ ovenRate: value });
}
