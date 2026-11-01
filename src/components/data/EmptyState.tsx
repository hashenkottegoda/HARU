import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand/BrandLogo";

type EmptyStateProps = {
  title: string;
  description?: ReactNode;
  /** Usually one call-to-action button or link. */
  action?: ReactNode;
  /** Heading level for the title, so it fits the page outline. Defaults to h2. */
  headingLevel?: "h1" | "h2";
};

export function EmptyState({ title, description, action, headingLevel = "h2" }: EmptyStateProps) {
  const Heading = headingLevel;
  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed bg-card px-4 py-12 text-center">
      <BrandLogo variant="mark" size="md" />
      <Heading className="max-w-full text-2xl wrap-anywhere">{title}</Heading>
      {description && (
        <div className="max-w-full wrap-anywhere text-muted-foreground sm:max-w-prose">
          {description}
        </div>
      )}
      {action}
    </div>
  );
}
