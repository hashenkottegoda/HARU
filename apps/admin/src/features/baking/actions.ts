"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guard";
import { validationFailed, type ActionResult } from "@haru/domain/action-result";
import {
  cancelDraftSchema,
  confirmSessionSchema,
  createDraftSchema,
  duplicateSessionSchema,
  reverseSessionSchema,
  updateDraftSchema,
} from "./schemas";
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

export async function confirmBakingSession(
  input: unknown,
): Promise<ActionResult<baking.ConfirmedSession>> {
  const admin = await requireAdmin();
  const parsed = confirmSessionSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await baking.confirmSession(parsed.data, admin.id);
  // Stock changed: the inventory pages show it.
  if (result.ok) {
    revalidateSession(result.data.sessionId);
    revalidatePath("/inventory", "layout");
  }
  return result;
}

export async function reverseBakingSession(
  input: unknown,
): Promise<ActionResult<baking.ConfirmedSession>> {
  const admin = await requireAdmin();
  const parsed = reverseSessionSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await baking.reverseSession(parsed.data, admin.id);
  if (result.ok) {
    revalidateSession(result.data.sessionId);
    revalidatePath("/inventory", "layout");
  }
  return result;
}

export async function duplicateBakingSession(
  input: unknown,
): Promise<ActionResult<baking.SavedDraft>> {
  const admin = await requireAdmin();
  const parsed = duplicateSessionSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await baking.duplicateSession(parsed.data, admin.id);
  if (result.ok) {
    revalidateSession(result.data.sessionId);
    revalidatePath(`/baking/${parsed.data.sessionId}`);
  }
  return result;
}
