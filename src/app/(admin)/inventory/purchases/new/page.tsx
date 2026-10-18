import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { PurchaseForm } from "@/features/inventory/components/PurchaseForm";
import { listPurchaseFormIngredients } from "@/features/inventory/queries";
import { requireAdmin } from "@/lib/auth/guard";
import { businessDay } from "@/lib/dates";

export const metadata: Metadata = { title: "Record purchase" };

export default async function RecordPurchasePage({
  searchParams,
}: PageProps<"/inventory/purchases/new">) {
  await requireAdmin();
  const { ingredient } = await searchParams;
  const ingredients = await listPurchaseFormIngredients();

  return (
    <>
      <BackLink href="/inventory">Inventory</BackLink>
      <PageHeader
        title="Record purchase"
        description="Choose the pack size you bought and how many. Stock and average cost update when you save."
      />
      {ingredients.length === 0 ? (
        <EmptyState
          title="No ingredients yet"
          description="Add an ingredient first, then record its purchases here."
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
        <PurchaseForm
          ingredients={ingredients}
          initialIngredientId={typeof ingredient === "string" ? ingredient : undefined}
          today={businessDay(new Date())}
        />
      )}
    </>
  );
}
