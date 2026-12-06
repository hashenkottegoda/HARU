import type { ReactNode } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { formatDay } from "@/lib/dates";
import { formatLKR } from "@haru/domain/money";
import type { SessionRow } from "../queries";
import { formatOvenTime } from "./format";
import { SessionStatusBadge } from "./SessionStatusBadge";

export const sessionLabel = (row: { bakedOn: string }) => `Baking on ${formatDay(row.bakedOn)}`;

const columns: Column<SessionRow>[] = [
  {
    key: "date",
    header: "Session",
    cell: (row) => (
      <span className="inline-flex flex-wrap items-center gap-2">
        <Link
          href={`/baking/${row.id}`}
          prefetch={false}
          className="font-semibold text-primary-strong underline-offset-4 hover:underline"
        >
          {sessionLabel(row)}
        </Link>
        <SessionStatusBadge status={row.status} />
      </span>
    ),
  },
  {
    key: "types",
    header: "Cookie types",
    cell: (row) => <span className="wrap-anywhere">{row.cookieTypes.join(", ")}</span>,
  },
  { key: "cookies", header: "Cookies", numeric: true, cell: (row) => row.cookiesProduced },
  { key: "oven", header: "Oven", numeric: true, cell: (row) => formatOvenTime(row.ovenMinutes) },
  {
    key: "cost",
    header: "Cost per cookie",
    numeric: true,
    cell: (row) => (
      <span className="inline-flex items-center justify-end gap-1">
        {row.costPerCookie === null ? "—" : formatLKR(row.costPerCookie)}
        {row.costIsEstimate && <span className="text-sm text-muted-foreground">(est.)</span>}
        {!row.complete && (
          <>
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning" />
            <span className="sr-only">(some ingredients have no price)</span>
          </>
        )}
      </span>
    ),
  },
];

export function SessionList({ rows, empty }: { rows: SessionRow[]; empty: ReactNode }) {
  return (
    <ResponsiveTable
      caption="Baking sessions"
      columns={columns}
      rows={rows}
      getRowKey={(row) => row.id}
      empty={empty}
    />
  );
}
