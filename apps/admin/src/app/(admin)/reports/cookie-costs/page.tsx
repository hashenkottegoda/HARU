import type { Metadata } from "next";
import { EmptyState } from "@/components/data/EmptyState";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { reportTitle } from "@/features/reports/components/catalog";
import { ReportRangeForm, rangeLabel } from "@/features/reports/components/ReportRangeForm";
import { ReversedBadge } from "@/features/reports/components/ReversedBadge";
import { cookieCostReport, type CookieCostRow } from "@/features/reports/queries";
import { reportRangeSchema } from "@/features/reports/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { formatDay } from "@/lib/dates";
import { formatLKR } from "@haru/domain/money";
import { formatQty } from "@/lib/units";

const TITLE = reportTitle("cookie-costs");
export const metadata: Metadata = { title: TITLE };

const columns: Column<CookieCostRow>[] = [
  {
    key: "type",
    header: "Cookie type",
    cell: (row) => (
      <span className="inline-flex max-w-full flex-wrap items-center gap-2">
        <span className="wrap-anywhere">{row.recipeName}</span>
        {row.reversed && <ReversedBadge />}
      </span>
    ),
  },
  {
    key: "weight",
    header: "Weight per cookie",
    numeric: true,
    cell: (row) => formatQty(row.cookieWeightG, "G"),
  },
  { key: "bakes", header: "Bakes", numeric: true, cell: (row) => row.bakes },
  { key: "cookies", header: "Cookies", numeric: true, cell: (row) => row.cookies },
  { key: "total", header: "Total cost", numeric: true, cell: (row) => formatLKR(row.totalCost) },
  {
    key: "perCookie",
    header: "Cost per cookie",
    numeric: true,
    cell: (row) => formatLKR(row.costPerCookie),
  },
  {
    key: "range",
    header: "Lowest – highest",
    numeric: true,
    cell: (row) => `${formatLKR(row.lowestPerCookie)} – ${formatLKR(row.highestPerCookie)}`,
  },
];

export default async function CookieCostsReportPage({
  searchParams,
}: PageProps<"/reports/cookie-costs">) {
  await requireAdmin();
  const range = reportRangeSchema.parse(await searchParams);
  const rows = await cookieCostReport(range);

  return (
    <>
      <BackLink href="/reports">Reports</BackLink>
      <PageHeader
        title={TITLE}
        description={`Sessions baked: ${rangeLabel(range, formatDay)}. Cost per cookie is the total cost ÷ cookies produced. Reversed sessions are on their own rows, marked.`}
      />
      <ReportRangeForm path="/reports/cookie-costs" range={range} />
      <ResponsiveTable
        caption={TITLE}
        columns={columns}
        rows={rows}
        getRowKey={(row) => `${row.reversed}:${row.recipeId}:${row.cookieWeightG}`}
        empty={
          <EmptyState
            title="No confirmed sessions"
            description="Costs appear here once a baking session in this range is confirmed."
          />
        }
      />
    </>
  );
}
