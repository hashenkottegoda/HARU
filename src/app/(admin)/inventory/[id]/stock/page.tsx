import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { StockChangeForm } from "@/features/inventory/components/StockChangeForm";
import { getIngredient } from "@/features/inventory/queries";
import {
  STOCK_CHANGE_KINDS,
  ingredientIdSchema,
  type StockChangeKind,
} from "@/features/inventory/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { formatQty } from "@/lib/units";

export const metadata: Metadata = { title: "Adjust stock" };

export default async function StockChangePage({
  params,
  searchParams,
}: PageProps<"/inventory/[id]/stock">) {
  await requireAdmin();
  const id = ingredientIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const ingredient = await getIngredient(id.data);
  if (!ingredient || ingredient.archived) notFound();
  // Opening stock only before anything else is recorded (ARCH §4.5); afterwards, adjustments.
  const kinds: readonly StockChangeKind[] = ingredient.hasMovements
    ? STOCK_CHANGE_KINDS.filter((kind) => kind !== "OPENING")
    : ["OPENING"];
  const requested = (await searchParams).kind;
  const initialKind = kinds.find((kind) => kind === requested) ?? kinds[0] ?? "OPENING";

  return (
    <>
      <BackLink href={`/inventory/${ingredient.id}`}>{ingredient.name}</BackLink>
      <PageHeader
        title={ingredient.hasMovements ? "Adjust stock" : "Set opening stock"}
        description={`${ingredient.name}: ${formatQty(ingredient.stockQty, ingredient.baseUnit)} in stock.`}
      />
      <div className="rounded-xl border bg-card p-5 sm:p-6">
        <StockChangeForm
          ingredient={{
            id: ingredient.id,
            name: ingredient.name,
            baseUnit: ingredient.baseUnit,
            stockQty: ingredient.stockQty,
            avgUnitCost: ingredient.avgUnitCost,
          }}
          kinds={kinds}
          initialKind={initialKind}
          defaultUnitCost={ingredient.estimate.unitCost}
        />
      </div>
    </>
  );
}
