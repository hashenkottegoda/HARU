import type { Metadata } from "next";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { ArchivedBadge } from "@/components/data/ArchivedBadge";
import { EmptyState } from "@/components/data/EmptyState";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { reportTitle } from "@/features/reports/components/catalog";
import { ReportRangeForm, rangeLabel } from "@/features/reports/components/ReportRangeForm";
import { recipeCostReport } from "@/features/reports/queries";
import { reportRangeSchema } from "@/features/reports/schemas";
import type { VersionCostRow } from "@/features/recipes/queries";
import { requireAdmin } from "@/lib/auth/guard";
import { formatDay, formatInstant } from "@/lib/dates";
import { formatLKR } from "@haru/domain/money";
import { formatQty } from "@/lib/units";

const TITLE = reportTitle("recipe-costs");
export const metadata: Metadata = { title: TITLE };

const columns: Column<VersionCostRow>[] = [
  {
    key: "version",
    header: "Recipe version",
    cell: (row) => (
      <span className="inline-flex max-w-full flex-wrap items-center gap-2">
        <Link
          href={`/recipes/${row.recipeId}/versions/${row.versionId}`}
          prefetch={false}
          className="min-w-0 font-semibold wrap-anywhere text-primary-strong underline-offset-4 hover:underline"
        >
          {row.recipeName} v{row.versionNumber}
        </Link>
        {row.isCurrent && <span className="text-sm text-muted-foreground">(current)</span>}
        {(row.archived || row.recipeArchived) && <ArchivedBadge />}
      </span>
    ),
  },
  { key: "created", header: "Saved", cell: (row) => formatInstant(row.createdAt) },
  {
    key: "dough",
    header: "Base dough",
    numeric: true,
    cell: (row) => formatQty(row.baseDoughG, "G"),
  },
  {
    key: "cost",
    header: "Ingredient cost",
    numeric: true,
    cell: (row) => (
      <span className="inline-flex items-center justify-end gap-1">
        {formatLKR(row.cost.recipeCost)}
        {!row.cost.complete && (
          <>
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning" />
            <span className="sr-only">(some ingredients have no price)</span>
          </>
        )}
      </span>
    ),
  },
  {
    key: "weight",
    header: "Weight per cookie",
    numeric: true,
    cell: (row) => formatQty(row.standardCookieWeightG, "G"),
  },
  {
    key: "perCookie",
    header: "Cost per cookie",
    numeric: true,
    cell: (row) => formatLKR(row.cost.costPerCookie),
  },
];

export default async function RecipeCostsReportPage({
  searchParams,
}: PageProps<"/reports/recipe-costs">) {
  await requireAdmin();
  const range = reportRangeSchema.parse(await searchParams);
  const rows = await recipeCostReport(range);

  return (
    <>
      <BackLink href="/reports">Reports</BackLink>
      <PageHeader
        title={TITLE}
        description={`Versions saved: ${rangeLabel(range, formatDay)}. Costs use today's prices, at each version's standard weight.`}
      />
      <ReportRangeForm path="/reports/recipe-costs" range={range} label="Saved" />
      <ResponsiveTable
        caption={TITLE}
        columns={columns}
        rows={rows}
        getRowKey={(row) => row.versionId}
        empty={
          <EmptyState title="No recipe versions" description="None were saved in this range." />
        }
      />
      {rows.some((row) => !row.cost.complete) && (
        <p className="mt-4 flex items-start gap-2 text-muted-foreground">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          Marked costs leave out ingredients that have no price yet.
        </p>
      )}
    </>
  );
}
