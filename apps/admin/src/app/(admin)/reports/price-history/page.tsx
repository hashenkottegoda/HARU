import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { listIngredients } from "@/features/inventory/queries";
import {
  MOVEMENT_LABEL,
  ingredientFiltersSchema,
  type MovementType,
} from "@/features/inventory/schemas";
import { reportTitle } from "@/features/reports/components/catalog";
import { formatPercent } from "@/features/reports/components/format";
import { ReportRangeForm, rangeLabel } from "@/features/reports/components/ReportRangeForm";
import { ReversedBadge } from "@/features/reports/components/ReversedBadge";
import {
  priceHistoryReport,
  type PurchasePriceRow,
  type WacChangeRow,
} from "@/features/reports/queries";
import { priceHistoryFiltersSchema } from "@/features/reports/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { formatDay, formatInstant } from "@/lib/dates";
import { formatLKR } from "@haru/domain/money";
import { formatQty, formatUnitCost } from "@/lib/units";

const TITLE = reportTitle("price-history");
export const metadata: Metadata = { title: TITLE };

const ingredientLink = (row: { ingredientId: string; ingredientName: string }) => (
  <Link
    href={`/inventory/${row.ingredientId}`}
    prefetch={false}
    className="min-w-0 font-semibold wrap-anywhere text-primary-strong underline-offset-4 hover:underline"
  >
    {row.ingredientName}
  </Link>
);

const purchaseColumns: Column<PurchasePriceRow>[] = [
  {
    key: "ingredient",
    header: "Ingredient",
    cell: (row) => (
      <span className="inline-flex max-w-full flex-wrap items-center gap-2">
        {ingredientLink(row)}
        {row.reversed && <ReversedBadge />}
      </span>
    ),
  },
  { key: "date", header: "Bought on", cell: (row) => formatDay(row.purchasedOn) },
  {
    key: "pack",
    header: "Pack size",
    cell: (row) => (
      <span className="wrap-anywhere">
        {formatQty(row.packSize, row.baseUnit, { summary: true })}
        {row.packLabel && ` (${row.packLabel})`}
      </span>
    ),
  },
  { key: "packs", header: "Packs", numeric: true, cell: (row) => row.packs },
  {
    key: "price",
    header: "Price per pack",
    numeric: true,
    cell: (row) => formatLKR(row.pricePerPack),
  },
  {
    key: "unit",
    header: "Unit price",
    numeric: true,
    cell: (row) => formatUnitCost(row.unitCost, row.baseUnit),
  },
  {
    key: "change",
    header: "Change",
    numeric: true,
    cell: (row) => formatPercent(row.changePercent, { signed: true }),
  },
];

const wacColumns: Column<WacChangeRow>[] = [
  { key: "ingredient", header: "Ingredient", cell: ingredientLink },
  { key: "when", header: "When", cell: (row) => formatInstant(row.occurredAt) },
  {
    key: "type",
    header: "Because of",
    cell: (row) => MOVEMENT_LABEL[row.type as MovementType] ?? row.type,
  },
  {
    key: "before",
    header: "Average before",
    numeric: true,
    cell: (row) => (row.before === null ? "—" : formatUnitCost(row.before, row.baseUnit)),
  },
  {
    key: "after",
    header: "Average after",
    numeric: true,
    cell: (row) => formatUnitCost(row.after, row.baseUnit),
  },
  {
    key: "change",
    header: "Change",
    numeric: true,
    cell: (row) => formatPercent(row.changePercent, { signed: true }),
  },
];

export default async function PriceHistoryReportPage({
  searchParams,
}: PageProps<"/reports/price-history">) {
  await requireAdmin();
  const filters = priceHistoryFiltersSchema.parse(await searchParams);
  const [report, ingredients] = await Promise.all([
    priceHistoryReport(filters),
    listIngredients(ingredientFiltersSchema.parse({ archived: "1" })),
  ]);

  return (
    <>
      <BackLink href="/reports">Reports</BackLink>
      <PageHeader
        title={TITLE}
        description={`${rangeLabel(filters, formatDay)}. Price changes compare the unit price with the ingredient's previous purchase; reversed purchases are marked and not compared with.`}
      />
      <ReportRangeForm
        path="/reports/price-history"
        range={filters}
        label="From"
        filtered={Boolean(filters.from || filters.to || filters.ingredient)}
      >
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="report-ingredient">Ingredient</Label>
          <NativeSelect
            id="report-ingredient"
            name="ingredient"
            defaultValue={filters.ingredient ?? ""}
          >
            <option value="">All ingredients</option>
            {ingredients.map((ingredient) => (
              <option key={ingredient.id} value={ingredient.id}>
                {ingredient.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      </ReportRangeForm>
      <h2 className="mb-3 text-xl">Purchase prices</h2>
      <ResponsiveTable
        caption="Purchase prices"
        columns={purchaseColumns}
        rows={report.purchases}
        getRowKey={(row) => row.id}
        empty={<EmptyState title="No purchases" description="None were recorded in this range." />}
      />
      <h2 className="mt-8 mb-3 text-xl">Average cost changes</h2>
      <p className="mb-3 text-muted-foreground">
        Purchases and stock added at a cost change an ingredient&apos;s average cost; baking and
        waste use it without changing it.
      </p>
      <ResponsiveTable
        caption="Average cost changes"
        columns={wacColumns}
        rows={report.wacChanges}
        getRowKey={(row) => row.movementId}
        empty={
          <EmptyState title="No average cost changes" description="None happened in this range." />
        }
      />
    </>
  );
}
