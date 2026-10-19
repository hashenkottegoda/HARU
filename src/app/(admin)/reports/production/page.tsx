import type { Metadata } from "next";
import { EmptyState } from "@/components/data/EmptyState";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { reportTitle } from "@/features/reports/components/catalog";
import {
  formatCount,
  formatPercent,
  formatSignedCount,
} from "@/features/reports/components/format";
import { ReportRangeForm, rangeLabel } from "@/features/reports/components/ReportRangeForm";
import { ReportTotals } from "@/features/reports/components/ReportTotals";
import { SessionCell } from "@/features/reports/components/SessionCell";
import { productionReport, type ProductionRow } from "@/features/reports/queries";
import { reportRangeSchema } from "@/features/reports/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { formatDay } from "@/lib/dates";
import { formatQty } from "@/lib/units";

const TITLE = reportTitle("production");
export const metadata: Metadata = { title: TITLE };

const columns: Column<ProductionRow>[] = [
  {
    key: "session",
    header: "Session",
    cell: (row) => <SessionCell id={row.sessionId} bakedOn={row.bakedOn} reversed={row.reversed} />,
  },
  {
    key: "type",
    header: "Cookie type",
    cell: (row) => <span className="wrap-anywhere">{row.cookieType}</span>,
  },
  {
    key: "weight",
    header: "Weight",
    numeric: true,
    cell: (row) => formatQty(row.cookieWeightG, "G"),
  },
  { key: "produced", header: "Produced", numeric: true, cell: (row) => row.produced },
  { key: "waste", header: "Wasted", numeric: true, cell: (row) => row.waste },
  { key: "saleable", header: "Saleable", numeric: true, cell: (row) => row.saleable },
  {
    key: "wastePercent",
    header: "Waste",
    numeric: true,
    cell: (row) => formatPercent(row.wastePercent),
  },
  {
    key: "expected",
    header: "Expected yield",
    numeric: true,
    cell: (row) => formatCount(row.expected),
  },
  {
    key: "variance",
    header: "Produced vs expected",
    numeric: true,
    cell: (row) => formatSignedCount(row.variance),
  },
];

export default async function ProductionReportPage({
  searchParams,
}: PageProps<"/reports/production">) {
  await requireAdmin();
  const range = reportRangeSchema.parse(await searchParams);
  const { rows, totals } = await productionReport(range);

  return (
    <>
      <BackLink href="/reports">Reports</BackLink>
      <PageHeader
        title={TITLE}
        description={`Sessions baked: ${rangeLabel(range, formatDay)}. The expected yield is the recipe's yield scaled to the dough made; reversed sessions are listed but left out of the totals.`}
      />
      <ReportRangeForm path="/reports/production" range={range} />
      <ReportTotals
        label="Totals"
        figures={[
          { label: "Produced", value: String(totals.produced) },
          { label: "Wasted", value: String(totals.waste) },
          { label: "Saleable", value: String(totals.saleable) },
          { label: "Waste", value: formatPercent(totals.wastePercent) },
          { label: "Expected yield", value: formatCount(totals.expected) },
          { label: "Produced vs expected", value: formatSignedCount(totals.variance) },
        ]}
      />
      <ResponsiveTable
        caption={TITLE}
        columns={columns}
        rows={rows}
        getRowKey={(row) => row.itemId}
        empty={
          <EmptyState
            title="No confirmed sessions"
            description="Production appears here once a session is confirmed."
          />
        }
      />
    </>
  );
}
