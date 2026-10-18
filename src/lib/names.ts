/** Postgres text can't store a NUL character, so text fields refuse it in validation (ARCH §9). */
export const hasNoNul = (value: string) => !value.includes("\u0000");

/** Trims and collapses inner whitespace, so "Brown  sugar " and "brown sugar" are the same name. */
export function normalizeName(value: string): string {
  // NFC, so "é" typed as one character or as e + accent is the same name.
  return value.normalize("NFC").trim().replace(/\s+/g, " ");
}
