import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { IngredientForm } from "@/features/inventory/components/IngredientForm";
import { getIngredient } from "@/features/inventory/queries";
import { ingredientIdSchema } from "@/features/inventory/schemas";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Edit ingredient" };

export default async function EditIngredientPage({ params }: PageProps<"/inventory/[id]/edit">) {
  await requireAdmin();
  const id = ingredientIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const ingredient = await getIngredient(id.data);
  if (!ingredient) notFound();

  return (
    <>
      <BackLink href={`/inventory/${ingredient.id}`}>{ingredient.name}</BackLink>
      <PageHeader
        title="Edit ingredient"
        description="Stock and cost change only through purchases and stock changes."
      />
      <div className="rounded-xl border bg-card p-5 sm:p-6">
        <IngredientForm
          ingredientId={ingredient.id}
          baseUnitLocked={ingredient.hasMovements}
          defaultValues={{
            name: ingredient.name,
            category: ingredient.category,
            baseUnit: ingredient.baseUnit,
            gramsPerUnit: ingredient.baseUnit === "G" ? "" : ingredient.gramsPerUnit,
            lowStockThreshold:
              ingredient.lowStockThreshold === "0" ? "" : ingredient.lowStockThreshold,
            supplier: ingredient.supplier ?? "",
            notes: ingredient.notes ?? "",
          }}
        />
      </div>
    </>
  );
}
