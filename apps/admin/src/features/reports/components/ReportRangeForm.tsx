import type { ReactNode } from "react";
import Link from "next/link";
import { Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ReportRange } from "../schemas";

/**
 * The date-range filter every report has (GET, so the range is in the URL). `children` adds
 * report-specific fields; `filtered` shows "Clear".
 */
export function ReportRangeForm({
  path,
  range,
  label = "Baked",
  filtered = Boolean(range.from || range.to),
  children,
}: {
  path: string;
  range: ReportRange;
  /** Which date the range applies to, e.g. "Baked" or "Bought". */
  label?: string;
  filtered?: boolean;
  children?: ReactNode;
}) {
  return (
    <form
      role="search"
      aria-label="Filter the report"
      className="mb-6 grid gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,14rem))_auto] lg:items-end"
    >
      {children}
      <div className="flex min-w-0 flex-col gap-2">
        <Label htmlFor="report-from">{label} from</Label>
        <Input id="report-from" name="from" type="date" defaultValue={range.from ?? ""} />
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <Label htmlFor="report-to">{label} to</Label>
        <Input id="report-to" name="to" type="date" defaultValue={range.to ?? ""} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary">
          <Filter aria-hidden="true" />
          Show
        </Button>
        {filtered && (
          <Button asChild variant="ghost">
            <Link href={path}>Clear</Link>
          </Button>
        )}
      </div>
    </form>
  );
}

/** "All time", "From Oct 1, 2026", "Oct 1 – Oct 18, 2026" style description of a range. */
export function rangeLabel(range: ReportRange, format: (day: string) => string): string {
  if (range.from && range.to) return `${format(range.from)} to ${format(range.to)}`;
  if (range.from) return `From ${format(range.from)}`;
  if (range.to) return `Up to ${format(range.to)}`;
  return "All time";
}
