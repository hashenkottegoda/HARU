import { fail, type ActionResult } from "./action-result";

/**
 * An expected business failure thrown inside a transaction so it rolls back (ARCH §6.1).
 * Services catch it and return it as an ActionResult; it never reaches the client as a throw.
 */
export class DomainError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "DomainError";
  }

  toResult(): ActionResult<never> {
    return fail(this.code, this.message, this.fieldErrors);
  }
}

/** Runs `work`, turning a DomainError into a failed ActionResult. Other errors still throw. */
export async function catchDomainError<T>(
  work: () => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof DomainError) return error.toResult();
    throw error;
  }
}
