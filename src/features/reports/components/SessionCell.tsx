import Link from "next/link";
import { formatDay } from "@/lib/dates";
import { ReversedBadge } from "./ReversedBadge";

/** A session's baking day, linking to the session, with a badge when it was reversed. */
export function SessionCell({
  id,
  bakedOn,
  reversed,
}: {
  id: string;
  bakedOn: string;
  reversed: boolean;
}) {
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-2">
      <Link
        href={`/baking/${id}`}
        prefetch={false}
        className="min-w-0 font-semibold wrap-anywhere text-primary-strong underline-offset-4 hover:underline"
      >
        Baking on {formatDay(bakedOn)}
      </Link>
      {reversed && <ReversedBadge />}
    </span>
  );
}
