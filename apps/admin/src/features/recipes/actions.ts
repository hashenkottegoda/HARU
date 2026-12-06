"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guard";
import { fail, validationFailed, type ActionResult } from "@haru/domain/action-result";
import {
  archiveCookieTypeSchema,
  archiveRecipeVersionSchema,
  cookieTypeImageSchema,
  createCookieTypeSchema,
  removeCookieTypeImageSchema,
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

/** Uploads (or replaces) a cookie type's image. Takes the form's FormData. */
export async function uploadCookieTypeImage(formData: FormData): Promise<CookieTypeResult> {
  await requireAdmin();
  if (!(formData instanceof FormData)) return fail("VALIDATION", "Choose an image to upload.");
  const parsed = cookieTypeImageSchema.safeParse({
    recipeId: formData.get("recipeId"),
    image: formData.get("image"),
  });
  if (!parsed.success) return validationFailed(parsed.error);
  const bytes = new Uint8Array(await parsed.data.image.arrayBuffer());
  const result = await recipes.setCookieTypeImage(parsed.data.recipeId, bytes);
  if (result.ok) refreshRecipes(result.data.recipeId);
  return result;
}

export async function removeCookieTypeImage(input: unknown): Promise<CookieTypeResult> {
  await requireAdmin();
  const parsed = removeCookieTypeImageSchema.safeParse(input);
  if (!parsed.success) return validationFailed(parsed.error);
  const result = await recipes.setCookieTypeImage(parsed.data.recipeId, null);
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
