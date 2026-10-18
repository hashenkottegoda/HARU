import path from "node:path";

/** Signed-in browser state saved by auth.setup.ts and loaded by every viewport project. */
export const ADMIN_STATE = path.resolve(import.meta.dirname, "../.auth/admin.json");
