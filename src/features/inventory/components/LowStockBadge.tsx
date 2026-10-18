import { TriangleAlert } from "lucide-react";

/** Low-stock marker: an icon and text, never colour alone (ARCHITECTURE §7.5). */
export function LowStockBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-warning-bg px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap text-warning">
      <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
      Low stock
    </span>
  );
}

export function ArchivedBadge() {
  return (
    <span className="inline-flex items-center rounded-full border border-border bg-muted px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap text-muted-foreground">
      Archived
    </span>
  );
}
