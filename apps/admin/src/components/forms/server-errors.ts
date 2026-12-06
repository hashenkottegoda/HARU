import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import type { FormErrorItem } from "./FormErrorSummary";

/**
 * Shows a failed ActionResult's field errors on the form (the server re-validates everything,
 * ARCH §9). Returns true when at least one field was flagged; the first one gets focus.
 */
export function applyFieldErrors<T extends FieldValues>(
  setError: UseFormSetError<T>,
  fieldErrors: Record<string, string[]> | undefined,
  fields: readonly string[],
): boolean {
  let first = true;
  for (const [field, messages] of Object.entries(fieldErrors ?? {})) {
    if (!fields.includes(field) || !messages[0]) continue;
    setError(field as Path<T>, { message: messages[0] }, { shouldFocus: first });
    first = false;
  }
  return !first;
}

/** React Hook Form errors as FormErrorSummary items, in the order the fields appear. */
export function summaryItems(
  errors: Partial<Record<string, { message?: unknown } | undefined>>,
  labels: Readonly<Record<string, string>>,
): FormErrorItem[] {
  return Object.entries(labels).flatMap(([fieldId, label]) => {
    const message = errors[fieldId]?.message;
    return typeof message === "string" && message ? [{ fieldId, label, message }] : [];
  });
}
