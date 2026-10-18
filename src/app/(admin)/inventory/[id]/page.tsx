import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleCheck, PackagePlus, Pencil, Scale } from "lucide-react";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import {
  ArchiveIngredientButton,
  ArchiveOptionButton,
} from "@/features/inventory/components/ArchiveControls";
import { ArchivedBadge, LowStockBadge } from "@/features/inventory/components/LowStockBadge";
import { MovementLedger } from "@/features/inventory/components/MovementLedger";
import { PurchaseHistory } from "@/features/inventory/components/PurchaseHistory";
import { PurchaseOptionForm } from "@/features/inventory/components/PurchaseOptionForm";
import { getIngredient, listMovements, listPurchases } from "@/features/inventory/queries";
import {
  CATEGORY_LABEL,
  ingredientIdSchema,
  movementFiltersSchema,
} from "@/features/inventory/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { formatInstant } from "@/lib/dates";
import { formatLKR } from "@/lib/money";
import { BASE_UNIT_LABEL, formatQty, formatUnitCost } from "@/lib/units";

export const metadata: Metadata = { title: "Ingredient" };

const RECORDED: Record<string, string> = {
  purchase: "Purchase recorded. Stock and average cost are updated.",
  stock: "Stock change recorded.",
  reversal: "Purchase reversed.",
};

export default async function IngredientPage({
  params,
  searchParams,
}: PageProps<"/inventory/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const parsedId = ingredientIdSchema.safeParse(id);
  if (!parsedId.success) notFound();
  const ingredient = await getIngredient(parsedId.data);
  if (!ingredient) notFound();
  const query = await searchParams;
  const filters = movementFiltersSchema.parse(query);
  const [purchases, ledger] = await Promise.all([
    listPurchases(ingredient.id),
    listMovements(ingredient.id, filters),
  ]);
  const recorded = typeof query.recorded === "string" ? RECORDED[query.recorded] : undefined;
  const unit = ingredient.baseUnit;
  const activeOptions = ingredient.options.filter((option) => !option.archived);

  return (
    <>
      <BackLink href="/inventory">Inventory</BackLink>
      <PageHeader
        title={ingredient.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            {CATEGORY_LABEL[ingredient.category]} · {BASE_UNIT_LABEL[unit]}
            {unit !== "G" && (
              <>
                {" "}
                · {ingredient.gramsPerUnit} g per {unit === "PIECE" ? "piece" : "ml"}
              </>
            )}
            {ingredient.archived && <ArchivedBadge />}
            {ingredient.isLow && !ingredient.archived && <LowStockBadge />}
          </span>
        }
        actions={
          !ingredient.archived && (
            <>
              <Button asChild>
                <Link href={`/inventory/purchases/new?ingredient=${ingredient.id}`}>
                  <PackagePlus aria-hidden="true" />
                  Record purchase
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link
                  href={`/inventory/${ingredient.id}/stock${ingredient.hasMovements ? "" : "?kind=OPENING"}`}
                >
                  <Scale aria-hidden="true" />
                  {ingredient.hasMovements ? "Adjust stock" : "Set opening stock"}
                </Link>
              </Button>
            </>
          )
        }
      />
      {recorded && (
        <p
          role="status"
          className="mb-6 flex items-center gap-2 rounded-lg bg-success-bg px-4 py-3 font-semibold text-success"
        >
          <CircleCheck aria-hidden="true" className="size-5 shrink-0" />
          {recorded}
        </p>
      )}

      <section aria-labelledby="stock-heading" className="mb-8">
        <h2 id="stock-heading" className="sr-only">
          Stock
        </h2>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="In stock" value={formatQty(ingredient.stockQty, unit, { summary: true })} />
          <Stat
            label="Average cost"
            value={
              ingredient.avgUnitCost === null
                ? "Not known yet"
                : formatUnitCost(ingredient.avgUnitCost, unit)
            }
          />
          <Stat label="Stock value" value={formatLKR(ingredient.value)} />
          <Stat
            label="Low-stock threshold"
            value={
              ingredient.lowStockThreshold === "0"
                ? "None"
                : formatQty(ingredient.lowStockThreshold, unit)
            }
          />
        </dl>
        {ingredient.avgUnitCost === null && (
          <p className="mt-3 text-muted-foreground">
            {ingredient.estimate.unitCost
              ? `Estimates use the latest pack price: ${formatUnitCost(ingredient.estimate.unitCost, unit)}.`
              : "No price yet: add a pack size with a price, or record a purchase."}
          </p>
        )}
        {(ingredient.supplier || ingredient.notes) && (
          <div className="mt-4 rounded-xl border bg-card p-4">
            {ingredient.supplier && (
              <p className="wrap-anywhere">Supplier: {ingredient.supplier}</p>
            )}
            {ingredient.notes && (
              <p className="mt-1 wrap-anywhere whitespace-pre-line text-muted-foreground">
                {ingredient.notes}
              </p>
            )}
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-start gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href={`/inventory/${ingredient.id}/edit`}>
              <Pencil aria-hidden="true" />
              Edit details
            </Link>
          </Button>
          <ArchiveIngredientButton
            ingredientId={ingredient.id}
            name={ingredient.name}
            archived={ingredient.archived}
          />
        </div>
      </section>

      <section aria-labelledby="options-heading" className="mb-8">
        <h2 id="options-heading" className="mb-1 text-2xl">
          Pack sizes
        </h2>
        <p className="mb-4 text-muted-foreground">
          The sizes you buy this in, each with its latest known price.
        </p>
        {ingredient.options.length === 0 ? (
          <p className="mb-4 text-muted-foreground">No pack sizes saved yet.</p>
        ) : (
          <ul
            className="mb-6 grid gap-3 md:grid-cols-2 2xl:grid-cols-3"
            aria-label="Saved pack sizes"
          >
            {ingredient.options.map((option) => {
              const size = formatQty(option.packSize, unit, { summary: true });
              const name = option.label ? `${option.label} · ${size}` : size;
              return (
                <li key={option.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold wrap-anywhere">{name}</span>
                    {option.archived && <ArchivedBadge />}
                  </div>
                  <p className="tabular-nums">
                    {option.latestPrice ? (
                      <>
                        {formatLKR(option.latestPrice)} per pack
                        {option.latestPriceAt && (
                          <span className="block text-sm text-muted-foreground">
                            Since {formatInstant(option.latestPriceAt)}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-muted-foreground">No price yet</span>
                    )}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {!option.archived && (
                      <Button asChild variant="outline" size="sm">
                        <Link
                          href={`/inventory/${ingredient.id}/options/${option.id}/edit`}
                          aria-label={`Edit ${name}`}
                        >
                          <Pencil aria-hidden="true" />
                          Edit
                        </Link>
                      </Button>
                    )}
                    <ArchiveOptionButton
                      optionId={option.id}
                      label={name}
                      archived={option.archived}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {!ingredient.archived && (
          <div className="rounded-xl border bg-card p-4 sm:p-5">
            <h3 className="mb-3 text-lg">Add a pack size</h3>
            <PurchaseOptionForm ingredientId={ingredient.id} baseUnit={unit} />
          </div>
        )}
        {activeOptions.length === 0 && ingredient.options.length > 0 && (
          <p className="mt-3 text-muted-foreground">All pack sizes are archived.</p>
        )}
      </section>

      <section aria-labelledby="purchases-heading" className="mb-8">
        <h2 id="purchases-heading" className="mb-4 text-2xl">
          Purchase history
        </h2>
        <PurchaseHistory rows={purchases} baseUnit={unit} />
      </section>

      <section id="ledger" aria-labelledby="ledger-heading" className="scroll-mt-20">
        <h2 id="ledger-heading" className="mb-1 text-2xl">
          Stock ledger
        </h2>
        <p className="mb-4 text-muted-foreground">
          Every stock change, newest first. Entries are never edited or deleted.
        </p>
        <MovementLedger
          ingredientId={ingredient.id}
          baseUnit={unit}
          rows={ledger.rows}
          filters={filters}
          page={ledger.page}
          pageCount={ledger.pageCount}
          total={ledger.total}
        />
      </section>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border bg-card p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-xl font-bold wrap-anywhere tabular-nums">{value}</dd>
    </div>
  );
}
