"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guard";
import { validationFailed, type ActionResult } from "@haru/domain/action-result";
import {
  addPurchaseOptionSchema,
  archiveIngredientSchema,
  archivePurchaseOptionSchema,
  ingredientSchema,
  recordPurchaseSchema,
  reversePurchaseSchema,
  stockChangeSchema,
  updateIngredientSchema,
  updatePurchaseOptionSchema,
} from "./schemas";
import * as inventory from "./service";

// Thin Server Actions (ARCH §3.2): requireAdmin → Zod safeParse → service → ActionResult.

type IngredientResult = ActionResult<{ ingredientId: string }>;
type OptionResult = ActionResult<{ optionId: string }>;
type PurchaseResult = ActionResult<{ purchaseId: string; ingredientId: string }>;
type MovementResult = ActionResult<{ movementId: string; ingredientId: string }>;

function refreshInventory(ingredientId?: string) {
  revalidatePath("/inventory");
  if (ingredientId) revalidatePath(`/inventory/${ingredientId}`);
}

export async function createIngredient(input: unknown): Promise<IngredientResult> {
  const admin = await requireAdmin();
  const parsed = ingredientSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await inventory.createIngredient(parsed.data, admin.id);
  if (result.ok) refreshInventory();
  return result;
}

export async function updateIngredient(input: unknown): Promise<IngredientResult> {
  await requireAdmin();
  const parsed = updateIngredientSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const { ingredientId, ...fields } = parsed.data;
  const result = await inventory.updateIngredient(ingredientId, fields);
  if (result.ok) refreshInventory(ingredientId);
  return result;
}

export async function archiveIngredient(input: unknown): Promise<IngredientResult> {
  await requireAdmin();
  const parsed = archiveIngredientSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await inventory.setIngredientArchived(
    parsed.data.ingredientId,
    parsed.data.archived,
  );
  if (result.ok) refreshInventory(parsed.data.ingredientId);
  return result;
}

export async function addPurchaseOption(input: unknown): Promise<OptionResult> {
  const admin = await requireAdmin();
  const parsed = addPurchaseOptionSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await inventory.addPurchaseOption(parsed.data, admin.id);
  if (result.ok) refreshInventory(parsed.data.ingredientId);
  return result;
}

export async function updatePurchaseOption(input: unknown): Promise<OptionResult> {
  await requireAdmin();
  const parsed = updatePurchaseOptionSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await inventory.updatePurchaseOption(parsed.data);
  if (result.ok) refreshInventory(result.data.ingredientId);
  return result;
}

export async function archivePurchaseOption(input: unknown): Promise<OptionResult> {
  await requireAdmin();
  const parsed = archivePurchaseOptionSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await inventory.setPurchaseOptionArchived(
    parsed.data.optionId,
    parsed.data.archived,
  );
  if (result.ok) refreshInventory(result.data.ingredientId);
  return result;
}

export async function recordPurchase(input: unknown): Promise<PurchaseResult> {
  const admin = await requireAdmin();
  const parsed = recordPurchaseSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await inventory.recordPurchase(parsed.data, admin.id);
  if (result.ok) refreshInventory(result.data.ingredientId);
  return result;
}

export async function reversePurchase(input: unknown): Promise<MovementResult> {
  const admin = await requireAdmin();
  const parsed = reversePurchaseSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await inventory.reversePurchase(parsed.data, admin.id);
  if (result.ok) refreshInventory(result.data.ingredientId);
  return result;
}

export async function recordStockChange(input: unknown): Promise<MovementResult> {
  const admin = await requireAdmin();
  const parsed = stockChangeSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await inventory.recordStockChange(parsed.data, admin.id);
  if (result.ok) refreshInventory(result.data.ingredientId);
  return result;
}
