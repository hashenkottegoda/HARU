import { cn } from "@/lib/utils";
import { STATUS_LABEL, type BakingStatus } from "../schemas";

const STYLE: Record<BakingStatus, string> = {
  DRAFT: "border-border bg-muted text-muted-foreground",
  CONFIRMED: "border-transparent bg-success-bg text-success",
  CANCELLED: "border-border bg-card text-muted-foreground",
  REVERSED: "border-transparent bg-warning-bg text-warning",
};

/** A session's status, always in words (never colour alone). */
export function SessionStatusBadge({ status }: { status: BakingStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap",
        STYLE[status],
      )}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}
