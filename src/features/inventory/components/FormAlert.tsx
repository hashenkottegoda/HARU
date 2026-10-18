"use client";

import { useEffect, useRef } from "react";
import { CircleAlert } from "lucide-react";

/**
 * A form-level error (e.g. "This ingredient no longer exists"). It takes focus when a new
 * error arrives, so keyboard focus never drops to <body> after the disabled submit button.
 */
export function FormAlert({ error }: { error: { message: string } | null }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) ref.current?.focus();
  }, [error]);
  if (!error) return null;
  return (
    <p
      ref={ref}
      role="alert"
      tabIndex={-1}
      className="flex items-start gap-2 rounded-lg border-2 border-destructive bg-card p-3 font-semibold wrap-anywhere text-destructive"
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      {error.message}
    </p>
  );
}
