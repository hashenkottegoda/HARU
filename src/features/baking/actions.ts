"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guard";
import { validationFailed, type ActionResult } from "@/lib/action-result";
import { cancelDraftSchema, createDraftSchema, updateDraftSchema } from "./schemas";
import * as baking from "./service";

// Thin Server Actions (ARCH §3.2): requireAdmin → Zod safeParse → service → ActionResult.

function revalidateSession(sessionId: string) {
  revalidatePath("/baking");
  revalidatePath(`/baking/${sessionId}`);
}

export async function createBakingDraft(input: unknown): Promise<ActionResult<baking.SavedDraft>> {
  const admin = await requireAdmin();
  const parsed = createDraftSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await baking.createDraft(parsed.data, admin.id);
  if (result.ok) revalidateSession(result.data.sessionId);
  return result;
}

export async function updateBakingDraft(input: unknown): Promise<ActionResult<baking.SavedDraft>> {
  await requireAdmin();
  const parsed = updateDraftSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await baking.updateDraft(parsed.data);
  if (result.ok) revalidateSession(result.data.sessionId);
  return result;
}

export async function cancelBakingDraft(input: unknown): Promise<ActionResult<baking.SavedDraft>> {
  const admin = await requireAdmin();
  const parsed = cancelDraftSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await baking.cancelDraft(parsed.data, admin.id);
  if (result.ok) revalidateSession(result.data.sessionId);
  return result;
}
