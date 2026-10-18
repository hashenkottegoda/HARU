import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { listRecipeFormIngredients } from "@/features/inventory/queries";
import { RecipeForm } from "@/features/recipes/components/RecipeForm";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "New cookie type" };

export default async function NewCookieTypePage() {
  await requireAdmin();
  const ingredients = await listRecipeFormIngredients();

  return (
    <>
      <BackLink href="/recipes">Recipes</BackLink>
      <PageHeader
        title="New cookie type"
        description="Enter the standard recipe. It is saved as version 1; later changes save new versions."
      />
      {ingredients.length === 0 ? (
        <EmptyState
          title="No ingredients yet"
          description="Add the ingredients you bake with first, then build the recipe from them."
          action={
            <Button asChild>
              <Link href="/inventory/new">
                <Plus aria-hidden="true" />
                Add ingredient
              </Link>
            </Button>
          }
        />
      ) : (
        <div className="rounded-xl border bg-card p-5 sm:p-6">
          <RecipeForm mode="create" ingredients={ingredients} />
        </div>
      )}
    </>
  );
}
