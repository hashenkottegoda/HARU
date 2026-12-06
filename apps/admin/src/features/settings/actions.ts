"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guard";
import { validationFailed, type ActionResult } from "@haru/domain/action-result";
import { ovenRateSchema } from "./schemas";
import { updateOvenRate } from "./service";

export async function saveOvenRate(input: unknown): Promise<ActionResult<{ ovenRate: string }>> {
  const admin = await requireAdmin();
  const parsed = ovenRateSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await updateOvenRate(parsed.data, admin.id);
  if (result.ok) revalidatePath("/settings");
  return result;
}
