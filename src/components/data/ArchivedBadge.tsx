/** Marks an archived (hidden, never deleted) item, in text rather than colour alone. */
export function ArchivedBadge() {
  return (
    <span className="inline-flex items-center rounded-full border border-border bg-muted px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap text-muted-foreground">
      Archived
    </span>
  );
}
