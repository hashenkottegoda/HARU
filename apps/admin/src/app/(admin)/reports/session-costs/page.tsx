import type { Metadata } from "next";
import { EmptyState } from "@/components/data/EmptyState";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { reportTitle } from "@/features/reports/components/catalog";
import { ReportRangeForm, rangeLabel } from "@/features/reports/components/ReportRangeForm";
import { ReportTotals } from "@/features/reports/components/ReportTotals";
import { SessionCell } from "@/features/reports/components/SessionCell";
import { sessionCostReport, type SessionCostRow } from "@/features/reports/queries";
import { reportRangeSchema } from "@/features/reports/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { formatDay } from "@/lib/dates";
import { formatLKR } from "@haru/domain/money";

const TITLE = reportTitle("session-costs");
export const metadata: Metadata = { title: TITLE };

const columns: Column<SessionCostRow>[] = [
  { key: "session", header: "Session", cell: (row) => <SessionCell {...row} /> },
  {
    key: "types",
    header: "Cookie types",
    cell: (row) => <span className="wrap-anywhere">{row.cookieTypes.join(", ")}</span>,
  },
  { key: "cookies", header: "Cookies", numeric: true, cell: (row) => row.cookies },
  {
    key: "ingredients",
    header: "Ingredients",
    numeric: true,
    cell: (row) => formatLKR(row.ingredientCost),
  },
  { key: "oven", header: "Oven", numeric: true, cell: (row) => formatLKR(row.ovenCost) },
  { key: "total", header: "Total", numeric: true, cell: (row) => formatLKR(row.totalCost) },
  {
    key: "perCookie",
    header: "Per cookie",
    numeric: true,
    cell: (row) => formatLKR(row.costPerCookie),
  },
];

export default async function SessionCostsReportPage({
  searchParams,
}: PageProps<"/reports/session-costs">) {
  await requireAdmin();
  const range = reportRangeSchema.parse(await searchParams);
  const { rows, totals } = await sessionCostReport(range);

  return (
    <>
      <BackLink href="/reports">Reports</BackLink>
      <PageHeader
        title={TITLE}
        description={`Sessions baked: ${rangeLabel(range, formatDay)}. Actual costs; reversed sessions are listed but left out of the totals.`}
      />
      <ReportRangeForm path="/reports/session-costs" range={range} />
      <ReportTotals
        label="Totals"
        figures={[
          { label: "Confirmed sessions", value: String(totals.sessions) },
          { label: "Cookies produced", value: String(totals.cookies) },
          { label: "Ingredient cost", value: formatLKR(totals.ingredientCost) },
          { label: "Oven cost", value: formatLKR(totals.ovenCost) },
          { label: "Total cost", value: formatLKR(totals.totalCost) },
          {
            label: "Cost per cookie",
            value: totals.costPerCookie === null ? "—" : formatLKR(totals.costPerCookie),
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
