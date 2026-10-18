import { TriangleAlert } from "lucide-react";

/** Where an estimate unit cost comes from (ARCH §4.6); the same values as `UnitCostSource`. */
export type CostSource = "WAC" | "LATEST_PRICE" | "NONE";

const SOURCE_LABEL: Record<CostSource, string> = {
  WAC: "Stock cost",
  LATEST_PRICE: "Latest pack price",
  NONE: "Missing prices",
};

/** Where a cost comes from (§4.6, D-39). Icon and text, never colour alone. */
export function CostSourceBadge({ source }: { source: CostSource }) {
  if (source === "NONE") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-warning-bg px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap text-warning">
        <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
        {SOURCE_LABEL.NONE}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-border bg-card px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap text-muted-foreground">
      {SOURCE_LABEL[source]}
    </span>
  );
}
