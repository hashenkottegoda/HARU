"use server";

import { endCurrentSession, requireAdmin } from "@/lib/auth/guard";

/**
 * The account menu's "Sign out". The form then does a full page load to /login, so nothing
 * from the admin pages stays in the document or the client router cache (QA review, M1).
 */
export async function signOut(): Promise<void> {
  await requireAdmin();
  await endCurrentSession();
}
