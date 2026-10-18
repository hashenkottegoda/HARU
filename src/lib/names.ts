/** Trims and collapses inner whitespace, so "Brown  sugar " and "brown sugar" are the same name. */
export function normalizeName(value: string): string {
  // NFC, so "é" typed as one character or as e + accent is the same name.
  return value.normalize("NFC").trim().replace(/\s+/g, " ");
}
