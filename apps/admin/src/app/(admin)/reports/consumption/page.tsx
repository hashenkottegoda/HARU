import type { Metadata } from "next";
import Link from "next/link";
import { ArchivedBadge } from "@/components/data/ArchivedBadge";
import { EmptyState } from "@/components/data/EmptyState";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { reportTitle } from "@/features/reports/components/catalog";
import { ReportRangeForm, rangeLabel } from "@/features/reports/components/ReportRangeForm";
import { ReportTotals } from "@/features/reports/components/ReportTotals";
import { consumptionReport, type ConsumptionReportRow } from "@/features/reports/queries";
import { reportRangeSchema } from "@/features/reports/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { formatDay } from "@/lib/dates";
import { formatLKR } from "@haru/domain/money";
import { formatQty, formatUnitCost } from "@/lib/units";

const TITLE = reportTitle("consumption");
export const metadata: Metadata = { title: TITLE };

const columns: Column<ConsumptionReportRow>[] = [
  {
    key: "ingredient",
    header: "Ingredient",
    cell: (row) => (
      <span className="inline-flex max-w-full flex-wrap items-center gap-2">
        <Link
          href={`/inventory/${row.id}`}
          prefetch={false}
          className="min-w-0 font-semibold wrap-anywhere text-primary-strong underline-offset-4 hover:underline"
        >
          {row.name}
        </Link>
        {row.archived && <ArchivedBadge />}
      </span>
    ),
  },
  {
    key: "baking",
    header: "Used in baking",
    numeric: true,
    cell: (row) => formatQty(row.bakingQty, row.baseUnit, { summary: true }),
  },
  {
    key: "bakingCost",
    header: "Baking cost",
    numeric: true,
    cell: (row) => formatLKR(row.bakingCost),
  },
  {
    key: "waste",
    header: "Wasted",
    numeric: true,
    cell: (row) => formatQty(row.wasteQty, row.baseUnit, { summary: true }),
  },
  {
    key: "wasteValue",
    header: "Waste value",
    numeric: true,
    cell: (row) => formatLKR(row.wasteValue),
  },
  {
    key: "stock",
    header: "In stock now",
    numeric: true,
    cell: (row) => (
      <span className="inline-flex flex-wrap items-center justify-end gap-2">
        {formatQty(row.stockQty, row.baseUnit, { summary: true })}
        {row.isLow && (
          <span className="inline-flex items-center rounded-full border border-transparent bg-warning-bg px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap text-warning">
            Low
          </span>
        )}
      </span>
    ),
  },
  {
    key: "wac",
    header: "Average cost",
    numeric: true,
    cell: (row) => (row.avgUnitCost === null ? "—" : formatUnitCost(row.avgUnitCost, row.baseUnit)),
  },
  { key: "value", header: "Stock value", numeric: true, cell: (row) => formatLKR(row.stockValue) },
];

export default async function ConsumptionReportPage({
  searchParams,
}: PageProps<"/reports/consumption">) {
  await requireAdmin();
  const range = reportRangeSchema.parse(await searchParams);
  const { rows, totals } = await consumptionReport(range);

  return (
    <>
      <BackLink href="/reports">Reports</BackLink>
      <PageHeader
        title={TITLE}
        description={`Baking (confirmed sessions) and waste: ${rangeLabel(range, formatDay)}. Stock is as of now.`}
      />
      <ReportRangeForm path="/reports/consumption" range={range} label="From" />
      <ReportTotals
        label="Totals"
        figures={[
          { label: "Used in baking", value: formatLKR(totals.bakingCost) },
          { label: "Wasted", value: formatLKR(totals.wasteValue) },
          { label: "Stock value now", value: formatLKR(totals.stockValue) },
        ]}
      />
      <ResponsiveTable
        caption={TITLE}
        columns={columns}
        rows={rows}
        getRowKey={(row) => row.id}
        empty={
          <EmptyState
            title="No ingredients yet"
            description="Add ingredients and record stock to see what is used."
          />
        }
      />
    </>
  );
}
