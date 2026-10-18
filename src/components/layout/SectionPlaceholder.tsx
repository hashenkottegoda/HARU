import { EmptyState } from "@/components/data/EmptyState";
import { PageHeader } from "./PageHeader";

// Temporary page body for sections that later milestones build. Remove when the section exists.
export function SectionPlaceholder({
  title,
  milestone,
  summary,
}: {
  title: string;
  milestone: string;
  summary: string;
}) {
  return (
    <>
      <PageHeader title={title} description={summary} />
      <EmptyState
        title="Not built yet"
        description={`This section arrives in milestone ${milestone} of the implementation plan.`}
      />
    </>
  );
}
