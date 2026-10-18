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

/** A failed Zod `safeParse` as a result, with one list of messages per field. */
export function validationFailed(error: z.ZodError): ActionResult<never> {
  const { fieldErrors } = z.flattenError(error);
  const byField: Record<string, string[]> = {};
  for (const [field, messages] of Object.entries(fieldErrors)) {
    if (Array.isArray(messages) && messages.length > 0) byField[field] = messages;
  }
  return fail("VALIDATION", "Check the highlighted fields and try again.", byField);
}
