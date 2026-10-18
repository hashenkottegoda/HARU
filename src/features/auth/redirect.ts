// Where to send an admin after sign-in. Only paths on this site are allowed, so a crafted
// `/login?next=https://evil.example` link can't turn the login page into an open redirect.
const PLACEHOLDER_ORIGIN = "http://haru.invalid";

export function safeRedirectPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return "/";
  // Browsers treat "\" like "/", so "/\evil.example" would leave the site. Control characters
  // (tab, newline) are stripped by URL parsers and can hide the same trick.
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return "/";
  let url: URL;
  try {
    url = new URL(value, PLACEHOLDER_ORIGIN);
  } catch {
    return "/";
  }
  if (url.origin !== PLACEHOLDER_ORIGIN) return "/";
  const path = `${url.pathname}${url.search}${url.hash}`;
  // Check the normalised path too: removing dot segments can turn "/.//evil.example" into
  // "//evil.example", which browsers treat as another host (QA + security review, M1).
  if (path.startsWith("//")) return "/";
  // Never bounce back to the login page itself.
  return url.pathname === "/login" ? "/" : path;
}

/** The login URL that returns to `path` afterwards. */
export function loginPath(path: string): string {
  const next = safeRedirectPath(path);
  return next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`;
}
