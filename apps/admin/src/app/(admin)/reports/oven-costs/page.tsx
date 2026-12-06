import type { Metadata } from "next";
import { EmptyState } from "@/components/data/EmptyState";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { formatOvenTime } from "@/features/baking/components/format";
import { reportTitle } from "@/features/reports/components/catalog";
import { ReportRangeForm, rangeLabel } from "@/features/reports/components/ReportRangeForm";
import { ReportTotals } from "@/features/reports/components/ReportTotals";
import { SessionCell } from "@/features/reports/components/SessionCell";
import { sessionCostReport, type SessionCostRow } from "@/features/reports/queries";
import { reportRangeSchema } from "@/features/reports/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { formatDay } from "@/lib/dates";
import { formatLKR } from "@haru/domain/money";

const TITLE = reportTitle("oven-costs");
export const metadata: Metadata = { title: TITLE };

const columns: Column<SessionCostRow>[] = [
  { key: "session", header: "Session", cell: (row) => <SessionCell {...row} /> },
  {
    key: "time",
    header: "Oven time",
    numeric: true,
    cell: (row) => formatOvenTime(row.ovenMinutes),
  },
  {
    key: "rate",
    header: "Rate per hour",
    numeric: true,
    cell: (row) => formatLKR(row.ovenRate),
  },
  { key: "oven", header: "Oven cost", numeric: true, cell: (row) => formatLKR(row.ovenCost) },
  { key: "cookies", header: "Cookies", numeric: true, cell: (row) => row.cookies },
  {
    key: "perCookie",
    header: "Oven per cookie",
    numeric: true,
    cell: (row) => formatLKR(row.ovenPerCookie),
  },
];

export default async function OvenCostsReportPage({
  searchParams,
}: PageProps<"/reports/oven-costs">) {
  await requireAdmin();
  const range = reportRangeSchema.parse(await searchParams);
  const { rows, totals } = await sessionCostReport(range);

  return (
    <>
      <BackLink href="/reports">Reports</BackLink>
      <PageHeader
        title={TITLE}
        description={`Sessions baked: ${rangeLabel(range, formatDay)}. Each session keeps the oven rate it was recorded at; reversed sessions are listed but left out of the totals.`}
      />
      <ReportRangeForm path="/reports/oven-costs" range={range} />
      <ReportTotals
        label="Totals"
        figures={[
          { label: "Confirmed sessions", value: String(totals.sessions) },
          { label: "Oven time", value: formatOvenTime(totals.ovenMinutes) },
          { label: "Oven cost", value: formatLKR(totals.ovenCost) },
          {
            label: "Oven cost per cookie",
            value: totals.ovenPerCookie === null ? "—" : formatLKR(totals.ovenPerCookie),
          },
        ]}
      />
      <ResponsiveTable
        caption={TITLE}
        columns={columns}
        rows={rows}
        getRowKey={(row) => row.id}
        empty={
          <EmptyState
            title="No confirmed sessions"
            description="Sessions appear here once they are confirmed."
          />
        }
      />
    </>
  );
}
