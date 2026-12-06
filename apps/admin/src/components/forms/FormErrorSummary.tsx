"use client";

import { useEffect, useId, useRef } from "react";

export type FormErrorItem = { fieldId: string; label: string; message: string };

type FormErrorSummaryProps = {
  errors: readonly FormErrorItem[];
  /**
   * Changes on every submit attempt (e.g. React Hook Form's `formState.submitCount`), so a
   * second failed submit moves focus here again. Re-renders while typing never steal focus.
   */
  submitCount?: number;
};

/**
 * Shown at the top of a form after a failed submit. It takes focus when it appears (and on
 * each new submit attempt) so keyboard and screen-reader users land on the list of problems;
 * each item links to its field.
 */
export function FormErrorSummary({ errors, submitCount }: FormErrorSummaryProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const shown = errors.length > 0;

  useEffect(() => {
    if (shown) ref.current?.focus();
  }, [shown, submitCount]);

  if (!shown) return null;

  return (
    <div
      ref={ref}
      tabIndex={-1}
      aria-labelledby={titleId}
      className="rounded-xl border-2 border-destructive bg-card p-4"
    >
      <h2 id={titleId} className="text-lg text-destructive">
        {errors.length === 1 ? "Please fix 1 problem" : `Please fix ${errors.length} problems`}
      </h2>
      <ul className="mt-2 list-disc pl-5">
        {errors.map((error, index) => (
          <li key={`${error.fieldId}-${index}`}>
            <a
              href={`#${error.fieldId}`}
              className="wrap-anywhere text-destructive underline underline-offset-4"
            >
              {error.label}: {error.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
