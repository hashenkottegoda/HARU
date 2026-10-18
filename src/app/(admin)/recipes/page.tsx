import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/layout/SectionPlaceholder";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Recipes" };

export default async function RecipesPage() {
  await requireAdmin();
  return (
    <SectionPlaceholder
      title="Recipes"
      milestone="M5"
      summary="Cookie types and their versioned recipes."
    />
  );
}
