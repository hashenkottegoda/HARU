import { z } from "zod";

/**
 * What every Server Action returns (ARCHITECTURE §3.2). Expected business failures are results,
 * not thrown errors; unauthenticated calls never get this far (requireAdmin redirects first).
 */
export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string; fieldErrors?: Record<string, string[]> };

export function ok<T>(data: T): ActionResult<T> {
  return { ok: true, data };
}

export function fail(
  code: string,
  message: string,
  fieldErrors?: Record<string, string[]>,
): ActionResult<never> {
  return fieldErrors ? { ok: false, code, message, fieldErrors } : { ok: false, code, message };
}

/**
 * A failed Zod `safeParse` as a result, with one list of messages per field. Nested fields keep
 * their full path (`lines.0.qty`), the same keys services use, so a form can mark the exact row.
 */
export function validationFailed(error: z.ZodError): ActionResult<never> {
  const byField: Record<string, string[]> = {};
  for (const issue of error.issues) {
    if (issue.path.length === 0) continue;
    const field = issue.path.map(String).join(".");
    (byField[field] ??= []).push(issue.message);
  }
  return fail("VALIDATION", "Check the highlighted fields and try again.", byField);
}
