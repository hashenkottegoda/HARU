import type { ReactNode } from "react";
import Link from "next/link";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { formatLKR } from "@haru/domain/money";
import { formatQty, formatUnitCost } from "@/lib/units";
import type { IngredientRow } from "../queries";
import { CATEGORY_LABEL } from "../schemas";
import { ArchivedBadge } from "@/components/data/ArchivedBadge";
import { LowStockBadge } from "./LowStockBadge";

const columns: Column<IngredientRow>[] = [
  {
    key: "name",
    header: "Ingredient",
    cell: (row) => (
      <Link
        href={`/inventory/${row.id}`}
        // One prefetch per row would render every ingredient's page on each visit to the list.
        prefetch={false}
        className="font-semibold wrap-anywhere text-primary-strong underline-offset-4 hover:underline"
      >
        {row.name}
      </Link>
    ),
  },
  { key: "category", header: "Category", cell: (row) => CATEGORY_LABEL[row.category] },
  {
    key: "stock",
    header: "Stock",
    numeric: true,
    cell: (row) => formatQty(row.stockQty, row.baseUnit, { summary: true }),
  },
  {
    key: "cost",
    header: "Avg cost",
    numeric: true,
    cell: (row) => (row.avgUnitCost === null ? "—" : formatUnitCost(row.avgUnitCost, row.baseUnit)),
  },
  { key: "value", header: "Value", numeric: true, cell: (row) => formatLKR(row.value) },
  {
    key: "status",
    header: "Status",
    cell: (row) =>
      row.archived ? <ArchivedBadge /> : row.isLow ? <LowStockBadge /> : <span>OK</span>,
  },
];

export function IngredientList({ rows, empty }: { rows: IngredientRow[]; empty: ReactNode }) {
  return (
    <ResponsiveTable
      caption="Ingredients"
      columns={columns}
      rows={rows}
      getRowKey={(row) => row.id}
      empty={empty}
    />
  );
}
