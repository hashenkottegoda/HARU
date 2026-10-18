/** One figure in a stats grid (`<dl>`): a label and a large tabular value. */
export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border bg-card p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-xl font-bold wrap-anywhere tabular-nums">{value}</dd>
    </div>
  );
}
