import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { ReversePurchaseForm } from "@/features/inventory/components/ReversePurchaseForm";
import { getPurchase } from "@/features/inventory/queries";
import { ingredientIdSchema } from "@/features/inventory/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { formatDay } from "@/lib/dates";
import { formatLKR } from "@haru/domain/money";
import { formatQty } from "@/lib/units";

export const metadata: Metadata = { title: "Reverse purchase" };

export default async function ReversePurchasePage({
  params,
}: PageProps<"/inventory/purchases/[purchaseId]/reverse">) {
  await requireAdmin();
  const id = ingredientIdSchema.safeParse((await params).purchaseId);
  if (!id.success) notFound();
  const purchase = await getPurchase(id.data);
  if (!purchase) notFound();
  const unit = purchase.baseUnit;

  return (
    <>
      <BackLink href={`/inventory/${purchase.ingredientId}`}>{purchase.ingredientName}</BackLink>
      <PageHeader
        title="Reverse purchase"
        description="For a purchase recorded by mistake. The purchase stays in the history."
      />
      <div className="flex max-w-2xl flex-col gap-5 rounded-xl border bg-card p-5 sm:p-6">
        <dl className="grid gap-2 sm:grid-cols-2">
          <Detail label="Date" value={formatDay(purchase.purchasedOn)} />
          <Detail
            label="Bought"
            value={`${purchase.packs} × ${formatQty(purchase.packSize, unit, { summary: true })}`}
          />
          <Detail label="Total" value={formatLKR(purchase.totalCost)} />
          <Detail
            label="In stock now"
            value={formatQty(purchase.stockQty, unit, { summary: true })}
          />
        </dl>
        {purchase.reversed ? (
          <p role="status" className="font-semibold">
            This purchase has already been reversed.
          </p>
        ) : (
          <>
            <p>
              This takes {formatQty(purchase.baseQty, unit, { summary: true })} back out of stock at
              the price paid. It needs that much in stock. Average costs already used are not
              recalculated.
            </p>
            <ReversePurchaseForm purchaseId={purchase.id} ingredientId={purchase.ingredientId} />
          </>
        )}
      </div>
    </>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
