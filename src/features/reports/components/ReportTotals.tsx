import { Stat } from "@/components/data/Stat";

/** A report's totals as a grid of figures, above its table. */
export function ReportTotals({
  label,
  figures,
}: {
  label: string;
  figures: readonly { label: string; value: string }[];
}) {
  return (
    <section aria-label={label} className="mb-6">
      <dl className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 lg:grid-cols-4">
        {figures.map((figure) => (
          <Stat key={figure.label} label={figure.label} value={figure.value} />
        ))}
      </dl>
    </section>
  );
}
