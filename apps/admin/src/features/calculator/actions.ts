"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guard";
import { validationFailed, type ActionResult } from "@haru/domain/action-result";
import { archiveCalculationSchema, saveCalculationSchema } from "./schemas";
import * as calculator from "./service";

// Thin Server Actions (ARCH §3.2): requireAdmin → Zod safeParse → service → ActionResult.

export async function saveCalculation(
  input: unknown,
): Promise<ActionResult<calculator.SavedCalculation>> {
  const admin = await requireAdmin();
  const parsed = saveCalculationSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await calculator.saveCalculation(parsed.data, admin.id);
  if (result.ok) revalidatePath("/calculator/saved");
  return result;
}

export async function archiveCalculation(
  input: unknown,
): Promise<ActionResult<calculator.SavedCalculation>> {
  await requireAdmin();
  const parsed = archiveCalculationSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await calculator.setCalculationArchived(
    parsed.data.calculationId,
    parsed.data.archived,
  );
  if (result.ok) {
    revalidatePath("/calculator/saved");
    revalidatePath(`/calculator/${parsed.data.calculationId}`);
  }
  return result;
}
