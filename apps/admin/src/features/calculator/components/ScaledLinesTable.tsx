import { TriangleAlert } from "lucide-react";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { Decimal, type Decimal as DecimalValue } from "@haru/domain/decimal";
import { formatLKR } from "@haru/domain/money";
import { formatQty, formatUnitCost, type BaseUnit } from "@/lib/units";

export type ScaledLineRow = {
  ingredientId: string;
  name: string;
  baseUnit: BaseUnit;
  displayQty: DecimalValue | string;
  costQty: DecimalValue | string;
  unitCost: string | null;
  lineCost: DecimalValue | string | null;
  /** Only in the live calculator: stock warnings belong to today, not to a saved snapshot. */
  shortBy?: DecimalValue | null;
};

const columns: Column<ScaledLineRow>[] = [
  {
    key: "ingredient",
    header: "Ingredient",
    cell: (line) => (
      <span className="flex flex-col gap-1">
        <span className="font-semibold wrap-anywhere">{line.name}</span>
        {line.shortBy && (
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-warning">
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
            Short by {formatQty(line.shortBy, line.baseUnit)}
          </span>
        )}
      </span>
    ),
  },
  {
    key: "qty",
    header: "Quantity",
    numeric: true,
    cell: (line) => (
      <span className="flex flex-col items-end gap-1">
        <span>{formatQty(line.displayQty, line.baseUnit)}</span>
        {line.baseUnit === "PIECE" && !new Decimal(line.costQty).eq(line.displayQty) && (
          <span className="text-sm text-muted-foreground">
            costed as {formatQty(line.costQty, "PIECE")}
          </span>
        )}
      </span>
    ),
  },
  {
    key: "unitCost",
    header: "Unit cost",
    numeric: true,
    cell: (line) => (line.unitCost ? formatUnitCost(line.unitCost, line.baseUnit) : "—"),
  },
  {
    key: "cost",
    header: "Cost",
    numeric: true,
    cell: (line) =>
      line.lineCost ? (
        formatLKR(line.lineCost)
      ) : (
        <span className="inline-flex items-center gap-1 font-semibold text-warning">
          <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
          No price
        </span>
      ),
  },
];

/** Scaled ingredient lines: display qty, "costed as N" for pieces, unit and line cost (§4.8). */
export function ScaledLinesTable({ rows }: { rows: readonly ScaledLineRow[] }) {
  return (
    <ResponsiveTable
      caption="Scaled ingredients"
      columns={columns}
      rows={rows}
      getRowKey={(row) => row.ingredientId}
    />
  );
}
