import type { Metadata } from "next";
import { TriangleAlert } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { reportTitle } from "@/features/reports/components/catalog";
import { formatPercent, formatSignedLKR } from "@/features/reports/components/format";
import { ReportRangeForm, rangeLabel } from "@/features/reports/components/ReportRangeForm";
import { ReportTotals } from "@/features/reports/components/ReportTotals";
import { SessionCell } from "@/features/reports/components/SessionCell";
import {
  costVarianceReport,
  type CostVarianceReport,
  type CostVarianceRow,
} from "@/features/reports/queries";
import { reportRangeSchema } from "@/features/reports/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { formatDay } from "@/lib/dates";
import { formatLKR } from "@haru/domain/money";

const TITLE = reportTitle("estimated-vs-actual");
export const metadata: Metadata = { title: TITLE };

const itemColumns: Column<CostVarianceRow>[] = [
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
    key: "estimated",
    header: "Estimated",
    numeric: true,
    cell: (row) => (
      <span className="inline-flex items-center justify-end gap-1">
        {formatLKR(row.estimated)}
        {!row.estimateComplete && (
          <>
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning" />
            <span className="sr-only">(some ingredients had no price)</span>
          </>
        )}
      </span>
    ),
  },
  { key: "actual", header: "Actual", numeric: true, cell: (row) => formatLKR(row.actual) },
  {
    key: "variance",
    header: "Difference",
    numeric: true,
    cell: (row) => formatSignedLKR(row.variance),
  },
  {
    key: "percent",
    header: "Difference %",
    numeric: true,
    cell: (row) => formatPercent(row.variancePercent, { signed: true }),
  },
];

type TypeRow = CostVarianceReport["byType"][number];
const typeColumns: Column<TypeRow>[] = [
  {
    key: "type",
    header: "Cookie type",
    cell: (row) => <span className="wrap-anywhere">{row.recipeName}</span>,
  },
  { key: "items", header: "Bakes", numeric: true, cell: (row) => row.items },
  { key: "estimated", header: "Estimated", numeric: true, cell: (row) => formatLKR(row.estimated) },
  { key: "actual", header: "Actual", numeric: true, cell: (row) => formatLKR(row.actual) },
  {
    key: "variance",
    header: "Difference",
    numeric: true,
    cell: (row) => formatSignedLKR(row.variance),
  },
  {
    key: "percent",
    header: "Difference %",
    numeric: true,
    cell: (row) => formatPercent(row.variancePercent, { signed: true }),
  },
];

export default async function EstimatedVsActualReportPage({
  searchParams,
}: PageProps<"/reports/estimated-vs-actual">) {
  await requireAdmin();
  const range = reportRangeSchema.parse(await searchParams);
  const { rows, byType, totals } = await costVarianceReport(range);

  return (
    <>
      <BackLink href="/reports">Reports</BackLink>
      <PageHeader
        title={TITLE}
        description={`Sessions baked: ${rangeLabel(range, formatDay)}. The estimate is the draft's last saved cost (ingredients and oven share); the actual cost is from confirmation. Reversed sessions are listed but left out of the totals.`}
      />
      <ReportRangeForm path="/reports/estimated-vs-actual" range={range} />
      <ReportTotals
        label="Totals"
        figures={[
          { label: "Estimated", value: formatLKR(totals.estimated) },
          { label: "Actual", value: formatLKR(totals.actual) },
          { label: "Difference", value: formatSignedLKR(totals.variance) },
          {
            label: "Difference %",
            value: formatPercent(totals.variancePercent, { signed: true }),
          },
        ]}
      />
      <h2 className="mb-3 text-xl">By cookie type</h2>
      <ResponsiveTable
        caption="Estimated vs actual by cookie type"
        columns={typeColumns}
        rows={byType}
        getRowKey={(row) => row.recipeId}
        empty={
          <EmptyState
            title="No confirmed sessions"
            description="Costs appear here once a session is confirmed."
          />
        }
      />
      <h2 className="mt-8 mb-3 text-xl">By session item</h2>
      <ResponsiveTable
        caption="Estimated vs actual by session item"
        columns={itemColumns}
        rows={rows}
        getRowKey={(row) => row.itemId}
        empty={<p className="text-muted-foreground">No session items in this range.</p>}
      />
    </>
  );
}
