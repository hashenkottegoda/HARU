import { z } from "zod";

// Zod schemas for this feature: shared by forms (client) and the server, which always re-checks.
// Every value that comes from a URL, a form or a request body is parsed with one of these first.

/** A cookie type id from the URL (UUID v7, as the database creates them). */
export const cookieIdSchema = z.uuid({ error: "Unknown cookie" });
