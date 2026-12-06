// Pure functions for this feature: no database, no React, no I/O, no clock. Unit tested.
// Anything that decides or computes (prices, totals, availability, wording) lives in a
// *.calc.ts file like this, so it can be tested without a server.

/** A cookie type as read from the database (see queries.ts). */
export type CookieRow = {
  id: string;
  name: string;
  description: string | null;
  imagePath: string | null;
};

/** What the public cookie list shows for one cookie. Plain strings only: safe to send to the client. */
export type CookieCard = {
  id: string;
  name: string;
  summary: string;
  imageUrl: string | null;
};

export const SUMMARY_MAX = 140;

/** The description shortened to whole words, at most SUMMARY_MAX characters, or "". */
export function summarise(description: string | null, max = SUMMARY_MAX): string {
  const text = (description ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:!?-]+$/, "")}…`;
}

/** The public URL of a cookie's photo (served by app/cookies/[id]/image/route.ts). */
export function cookieImageUrl(id: string): string {
  return `/cookies/${id}/image/`;
}

export function toCookieCard(row: CookieRow): CookieCard {
  return {
    id: row.id,
    name: row.name,
    summary: summarise(row.description),
    imageUrl: row.imagePath ? cookieImageUrl(row.id) : null,
  };
}
