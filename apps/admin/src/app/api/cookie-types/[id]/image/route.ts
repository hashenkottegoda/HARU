import { readImage } from "@/features/recipes/image-storage";
import { getCookieTypeImageName } from "@/features/recipes/queries";
import { recipeIdSchema } from "@/features/recipes/schemas";
import { getAdmin } from "@/lib/auth/guard";

// A cookie type's image (D-43), for signed-in admins only. The file name changes with every
// upload and the page links to ?v=<name>, so the browser may keep its private copy for a year.
export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/cookie-types/[id]/image">,
): Promise<Response> {
  if (!(await getAdmin())) return new Response("Sign in required.", { status: 401 });
  const id = recipeIdSchema.safeParse((await params).id);
  const name = id.success ? await getCookieTypeImageName(id.data) : null;
  const bytes = name ? await readImage(name) : null;
  if (!bytes) return new Response("Not Found", { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "image/webp",
      "Content-Length": String(bytes.length),
      "Cache-Control": "private, max-age=31536000, immutable",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
