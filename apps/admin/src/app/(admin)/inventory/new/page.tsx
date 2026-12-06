import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/PageHeader";
import { IngredientForm } from "@/features/inventory/components/IngredientForm";
import { requireAdmin } from "@/lib/auth/guard";
import { BackLink } from "@/components/layout/BackLink";

export const metadata: Metadata = { title: "Add ingredient" };

export default async function NewIngredientPage() {
  await requireAdmin();
  return (
    <>
      <BackLink href="/inventory">Inventory</BackLink>
      <PageHeader
        title="Add ingredient"
        description="Stock starts at 0. Record a purchase or set opening stock afterwards."
      />
      <div className="rounded-xl border bg-card p-5 sm:p-6">
        <IngredientForm />
      </div>
    </>
  );
}
