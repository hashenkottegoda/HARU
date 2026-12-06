/** Marks a reversed session or purchase: listed in a report, left out of its totals (§6.3). */
export function ReversedBadge() {
  return (
    <span className="inline-flex items-center rounded-full border border-transparent bg-warning-bg px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap text-warning">
      Reversed
    </span>
  );
}
