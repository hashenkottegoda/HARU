import type { ReactNode } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { ArchivedBadge } from "@/components/data/ArchivedBadge";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { formatInstant } from "@/lib/dates";
import { formatLKR } from "@haru/domain/money";
import { formatQty } from "@/lib/units";
import type { SavedCalculationRow } from "../queries";

export const calculationLabel = (row: { name: string | null; recipeName: string }) =>
  row.name ?? `${row.recipeName} calculation`;

const columns: Column<SavedCalculationRow>[] = [
  {
    key: "name",
    header: "Calculation",
    cell: (row) => (
      <span className="inline-flex flex-wrap items-center gap-2">
        <Link
          href={`/calculator/${row.id}`}
          prefetch={false}
          className="font-semibold wrap-anywhere text-primary-strong underline-offset-4 hover:underline"
        >
          {calculationLabel(row)}
        </Link>
        {row.archived && <ArchivedBadge />}
      </span>
    ),
  },
  {
    key: "type",
    header: "Cookie type",
    cell: (row) => (
      <span className="wrap-anywhere">
        {row.recipeName} · v{row.versionNumber}
      </span>
    ),
  },
  { key: "saved", header: "Saved", cell: (row) => formatInstant(row.createdAt) },
  {
    key: "size",
    header: "Cookies × weight",
    numeric: true,
    cell: (row) => `${row.cookies} × ${formatQty(row.cookieWeightG, "G")}`,
  },
  {
    key: "cost",
    header: "Cost per cookie",
    numeric: true,
    cell: (row) => (
      <span className="inline-flex items-center justify-end gap-1">
        {formatLKR(row.costPerCookie)}
        {!row.complete && (
          <>
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning" />
            <span className="sr-only">(some ingredients had no price)</span>
          </>
        )}
      </span>
    ),
  },
];

export function SavedCalculationList({
  rows,
  empty,
}: {
  rows: SavedCalculationRow[];
  empty: ReactNode;
}) {
  return (
    <ResponsiveTable
      caption="Saved calculations"
      columns={columns}
      rows={rows}
      getRowKey={(row) => row.id}
      empty={empty}
    />
  );
}
