import Link from "next/link";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { formatDay } from "@/lib/dates";
import { formatLKR } from "@haru/domain/money";
import { formatQty, type BaseUnit } from "@/lib/units";
import type { PurchaseRow } from "../queries";

/** Every purchase with its own pack size and price paid: the price history (ARCH §4.3). */
export function PurchaseHistory({ rows, baseUnit }: { rows: PurchaseRow[]; baseUnit: BaseUnit }) {
  const columns: Column<PurchaseRow>[] = [
    { key: "date", header: "Date", cell: (row) => formatDay(row.purchasedOn) },
    {
      key: "pack",
      header: "Bought",
      cell: (row) =>
        `${row.packs} × ${formatQty(row.packSize, baseUnit, { summary: true })}${row.optionLabel ? ` (${row.optionLabel})` : ""}`,
    },
    {
      key: "price",
      header: "Price per pack",
      numeric: true,
      cell: (row) => (
        <span className="inline-flex flex-wrap items-center justify-end gap-2">
          {formatLKR(row.pricePerPack)}
          {row.priceChanged && (
            <span className="rounded-full bg-secondary px-2 text-sm font-semibold text-secondary-foreground">
              New price
            </span>
          )}
        </span>
      ),
    },
    { key: "total", header: "Total", numeric: true, cell: (row) => formatLKR(row.totalCost) },
    { key: "by", header: "Recorded by", cell: (row) => row.createdByName },
    {
      key: "actions",
      header: "Actions",
      cell: (row) =>
        row.reversed ? (
          <span className="font-semibold text-muted-foreground">Reversed</span>
        ) : (
          <Link
            href={`/inventory/purchases/${row.id}/reverse`}
            prefetch={false}
            className="inline-flex min-h-11 items-center font-semibold text-destructive underline underline-offset-4"
            aria-label={`Reverse the purchase of ${formatDay(row.purchasedOn)}`}
          >
            Reverse
          </Link>
        ),
    },
  ];
  return (
    <ResponsiveTable
      caption="Purchase history"
      columns={columns}
      rows={rows}
      getRowKey={(row) => row.id}
      empty={<p className="text-muted-foreground">No purchases recorded yet.</p>}
    />
  );
}
