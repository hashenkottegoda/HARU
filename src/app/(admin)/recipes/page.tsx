import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/layout/SectionPlaceholder";

export const metadata: Metadata = { title: "Recipes" };

export default function RecipesPage() {
  return (
    <SectionPlaceholder
      title="Recipes"
      milestone="M5"
      summary="Cookie types and their versioned recipes."
    />
  );
}
