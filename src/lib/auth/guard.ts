import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getAuth } from "./auth";

/** The signed-in admin, narrowed to what pages and actions need. */
export type Admin = { id: string; name: string; email: string };

// One session lookup per request, however many components ask. Never wrap this in "use cache":
// a cached answer could outlive a sign-out or a disabled account (M0 security review).
const readAdmin = cache(async (): Promise<Admin | null> => {
  // headers() first: during prerendering it defers the page to request time, before the auth
  // instance (and its secret) is ever needed.
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) return null;
  const { user } = session;
  if (user.role !== "ADMIN" || user.disabledAt) return null;
  return { id: user.id, name: user.name, email: user.email };
});

/** The current admin, or null when signed out, expired or disabled. */
export function getAdmin(): Promise<Admin | null> {
  return readAdmin();
}

/**
 * Authorization for every Server Action, route handler and data-loading page (ARCH §9).
 * Redirects to /login (by throwing) when there is no valid admin session.
 */
export async function requireAdmin(): Promise<Admin> {
  const admin = await readAdmin();
  if (!admin) redirect("/login");
  return admin;
}

/** Deletes the current session row and clears the cookie. */
export async function endCurrentSession(): Promise<void> {
  const requestHeaders = await headers();
  await getAuth().api.signOut({ headers: requestHeaders });
}
