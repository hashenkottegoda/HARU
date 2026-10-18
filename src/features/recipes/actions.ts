"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guard";
import { validationFailed, type ActionResult } from "@/lib/action-result";
import {
  archiveCookieTypeSchema,
  archiveRecipeVersionSchema,
  createCookieTypeSchema,
  saveRecipeVersionSchema,
  updateCookieTypeSchema,
} from "./schemas";
import * as recipes from "./service";

// Thin Server Actions (ARCH §3.2): requireAdmin → Zod safeParse → service → ActionResult.

type VersionResult = ActionResult<recipes.SavedVersion>;
type CookieTypeResult = ActionResult<{ recipeId: string }>;

function refreshRecipes(recipeId?: string) {
  revalidatePath("/recipes");
  if (recipeId) revalidatePath(`/recipes/${recipeId}`, "layout");
}

export async function createCookieType(input: unknown): Promise<VersionResult> {
  const admin = await requireAdmin();
  const parsed = createCookieTypeSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await recipes.createCookieType(parsed.data, admin.id);
  if (result.ok) refreshRecipes();
  return result;
}

export async function saveRecipeVersion(input: unknown): Promise<VersionResult> {
  const admin = await requireAdmin();
  const parsed = saveRecipeVersionSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await recipes.saveRecipeVersion(parsed.data, admin.id);
  if (result.ok) refreshRecipes(result.data.recipeId);
  return result;
}

export async function updateCookieType(input: unknown): Promise<CookieTypeResult> {
  await requireAdmin();
  const parsed = updateCookieTypeSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await recipes.updateCookieType(parsed.data);
  if (result.ok) refreshRecipes(result.data.recipeId);
  return result;
}

export async function archiveCookieType(input: unknown): Promise<CookieTypeResult> {
  await requireAdmin();
  const parsed = archiveCookieTypeSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await recipes.setCookieTypeArchived(parsed.data.recipeId, parsed.data.archived);
  if (result.ok) refreshRecipes(result.data.recipeId);
  return result;
}

export async function archiveRecipeVersion(
  input: unknown,
): Promise<ActionResult<{ recipeId: string; versionId: string }>> {
  await requireAdmin();
  const parsed = archiveRecipeVersionSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await recipes.setRecipeVersionArchived(
    parsed.data.versionId,
    parsed.data.archived,
  );
  if (result.ok) refreshRecipes(result.data.recipeId);
  return result;
}
