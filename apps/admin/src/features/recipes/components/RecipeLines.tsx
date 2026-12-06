import { TriangleAlert } from "lucide-react";
import { ArchivedBadge } from "@/components/data/ArchivedBadge";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { formatLKR } from "@haru/domain/money";
import { formatQty, formatUnitCost } from "@/lib/units";
import type { RecipeLineView } from "../queries";

const columns: Column<RecipeLineView>[] = [
  {
    key: "ingredient",
    header: "Ingredient",
    cell: (line) => (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span className="font-semibold wrap-anywhere">{line.name}</span>
        {line.ingredientArchived && <ArchivedBadge />}
        {line.note && (
          <span className="w-full text-sm wrap-anywhere text-muted-foreground">{line.note}</span>
        )}
      </span>
    ),
  },
  {
    key: "qty",
    header: "Quantity",
    numeric: true,
    cell: (line) => formatQty(line.qty, line.baseUnit),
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

/** A version's ingredient lines with their cost at today's prices. */
export function RecipeLines({ lines }: { lines: RecipeLineView[] }) {
  return (
    <ResponsiveTable
      caption="Ingredients"
      columns={columns}
      rows={lines}
      getRowKey={(line) => line.ingredientId}
    />
  );
}
