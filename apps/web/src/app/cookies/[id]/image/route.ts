import { cookieIdSchema } from "@/features/cookies/schemas";
import { readCookieImage } from "@/features/cookies/queries";

// A listed cookie's photo. Public on purpose: the admin's own image route stays signed-in only.
// The id is checked with the feature's Zod schema before anything touches the database.
export async function GET(
  _request: Request,
  { params }: RouteContext<"/cookies/[id]/image">,
): Promise<Response> {
  const id = cookieIdSchema.safeParse((await params).id);
  const bytes = id.success ? await readCookieImage(id.data) : null;
  if (!bytes) return new Response("Not Found", { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "image/webp",
      "Content-Length": String(bytes.length),
      // A new upload gets a new file but keeps this URL, so browsers re-check after an hour.
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
