// Business dates are calendar days in Asia/Colombo (D-14); timestamps stay timestamptz.
export const BUSINESS_TIME_ZONE = "Asia/Colombo";

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The Colombo calendar day of an instant, as "YYYY-MM-DD". */
export function businessDay(instant: Date): string {
  return dayFormat.format(instant);
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar day written as "YYYY-MM-DD" (rejects 2026-02-30). */
export function isIsoDay(value: string): boolean {
  if (!ISO_DAY.test(value)) return false;
  // The pattern guarantees three numeric parts.
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.toISOString().slice(0, 10) === value;
}

/** A "YYYY-MM-DD" day as the Date Prisma stores in a `date` column (midnight UTC). */
export function dayToDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

/** A `date` column value back to "YYYY-MM-DD". */
export function dateToDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The first instant of a Colombo day (UTC+05:30, no daylight saving). */
export function startOfBusinessDay(day: string): Date {
  return new Date(`${day}T00:00:00.000+05:30`);
}

const displayDay = new Intl.DateTimeFormat("en-LK", { dateStyle: "medium", timeZone: "UTC" });
const displayInstant = new Intl.DateTimeFormat("en-LK", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: BUSINESS_TIME_ZONE,
});

/** "YYYY-MM-DD" → e.g. "Oct 18, 2026" (en-LK, like the settings page). */
export function formatDay(day: string): string {
  return displayDay.format(dayToDate(day));
}

/** An ISO timestamp in Colombo time, e.g. "Oct 18, 2026, 2:30 PM". */
export function formatInstant(iso: string): string {
  return displayInstant.format(new Date(iso));
}
