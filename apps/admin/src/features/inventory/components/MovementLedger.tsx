import Link from "next/link";
import { ChevronLeft, ChevronRight, Filter } from "lucide-react";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { formatInstant } from "@/lib/dates";
import { formatLKR } from "@haru/domain/money";
import { formatQty, formatUnitCost, type BaseUnit } from "@/lib/units";
import type { MovementRow } from "../queries";
import { MOVEMENT_LABEL, MOVEMENT_TYPES, type MovementFilters } from "../schemas";

type MovementLedgerProps = {
  ingredientId: string;
  baseUnit: BaseUnit;
  rows: MovementRow[];
  filters: MovementFilters;
  page: number;
  pageCount: number;
  total: number;
};

function signed(text: string, positive: boolean) {
  return positive ? `+${text}` : text;
}

/** The append-only stock ledger for one ingredient, newest first. */
export function MovementLedger({
  ingredientId,
  baseUnit,
  rows,
  filters,
  page,
  pageCount,
  total,
}: MovementLedgerProps) {
  const columns: Column<MovementRow>[] = [
    { key: "when", header: "When", cell: (row) => formatInstant(row.occurredAt) },
    {
      key: "type",
      header: "Type",
      cell: (row) => (
        <span>
          {MOVEMENT_LABEL[row.type]}
          {row.reason && (
            <span className="block text-sm wrap-anywhere text-muted-foreground">{row.reason}</span>
          )}
        </span>
      ),
    },
    {
      key: "qty",
      header: "Change",
      numeric: true,
      cell: (row) => signed(formatQty(row.qtyDelta, baseUnit), !row.qtyDelta.startsWith("-")),
    },
    {
      key: "cost",
      header: "Unit cost",
      numeric: true,
      cell: (row) => formatUnitCost(row.unitCost, baseUnit),
    },
    {
      key: "value",
      header: "Value",
      numeric: true,
      cell: (row) => signed(formatLKR(row.valueDelta), !row.valueDelta.startsWith("-")),
    },
    {
      key: "after",
      header: "Stock after",
      numeric: true,
      cell: (row) => formatQty(row.stockAfter, baseUnit),
    },
    {
      key: "wac",
      header: "Avg cost after",
      numeric: true,
      cell: (row) => formatUnitCost(row.avgUnitCostAfter, baseUnit),
    },
    { key: "by", header: "By", cell: (row) => row.createdByName },
  ];
  const query = (nextPage: number) => {
    const params = new URLSearchParams();
    if (filters.type) params.set("type", filters.type);
    if (filters.from) params.set("from", filters.from);
    if (filters.to) params.set("to", filters.to);
    params.set("page", String(nextPage));
    return `/inventory/${ingredientId}?${params.toString()}#ledger`;
  };
  return (
    <>
      <form
        aria-label="Filter the stock ledger"
        action={`/inventory/${ingredientId}#ledger`}
        className="mb-4 grid gap-4 sm:grid-cols-3 lg:grid-cols-[repeat(3,minmax(0,12rem))_auto] lg:items-end"
      >
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="ledger-type">Type</Label>
          <NativeSelect id="ledger-type" name="type" defaultValue={filters.type ?? ""}>
            <option value="">All types</option>
            {MOVEMENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {MOVEMENT_LABEL[type]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="ledger-from">From</Label>
          <Input id="ledger-from" name="from" type="date" defaultValue={filters.from ?? ""} />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="ledger-to">To</Label>
          <Input id="ledger-to" name="to" type="date" defaultValue={filters.to ?? ""} />
        </div>
        <div>
          <Button type="submit" variant="secondary">
            <Filter aria-hidden="true" />
            Filter
          </Button>
        </div>
      </form>
      <ResponsiveTable
        caption="Stock ledger"
        columns={columns}
        rows={rows}
        getRowKey={(row) => row.id}
        empty={
          <p className="text-muted-foreground">
            No stock movements
            {filters.type || filters.from || filters.to ? " match these filters" : " yet"}.
          </p>
        }
      />
      {pageCount > 1 && (
        <nav
          aria-label="Ledger pages"
          className="mt-4 flex flex-wrap items-center justify-between gap-3"
        >
          <p className="text-muted-foreground">
            Page {page} of {pageCount} · {total} movements
          </p>
          <div className="flex gap-2">
            {page > 1 && (
              <Button asChild variant="outline" size="sm">
                <Link href={query(page - 1)}>
                  <ChevronLeft aria-hidden="true" />
                  Newer
                </Link>
              </Button>
            )}
            {page < pageCount && (
              <Button asChild variant="outline" size="sm">
                <Link href={query(page + 1)}>
                  Older
                  <ChevronRight aria-hidden="true" />
                </Link>
              </Button>
            )}
          </div>
        </nav>
      )}
    </>
  );
}
