import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { PurchaseOptionForm } from "@/features/inventory/components/PurchaseOptionForm";
import { getPurchaseOption } from "@/features/inventory/queries";
import { ingredientIdSchema } from "@/features/inventory/schemas";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Edit pack size" };

export default async function EditPackSizePage({
  params,
}: PageProps<"/inventory/[id]/options/[optionId]/edit">) {
  await requireAdmin();
  const { id, optionId } = await params;
  const parsed = ingredientIdSchema.safeParse(optionId);
  if (!parsed.success) notFound();
  const option = await getPurchaseOption(parsed.data);
  if (!option || option.ingredientId !== id || option.archived) notFound();

  return (
    <>
      <BackLink href={`/inventory/${option.ingredientId}`}>{option.ingredientName}</BackLink>
      <PageHeader
        title="Edit pack size"
        description="Past purchases keep the size and price they were recorded with."
      />
      <div className="max-w-2xl rounded-xl border bg-card p-5 sm:p-6">
        <PurchaseOptionForm
          ingredientId={option.ingredientId}
          baseUnit={option.baseUnit}
          option={{
            id: option.id,
            label: option.label,
            packSize: option.packSize,
            latestPrice: option.latestPrice,
          }}
        />
      </div>
    </>
  );
}
