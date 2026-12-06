import { getAuth } from "@/lib/auth/auth";

// Better Auth's HTTP endpoints. This is the one route handler that can't call requireAdmin(),
// because signing in is how a session starts, so it exposes nothing else: sign-up is disabled,
// and sign-out and session reads happen on the server (src/lib/auth/guard.ts). Every other
// Better Auth path (password reset, update-user, list-sessions…) answers 404 here.
const PUBLIC_ENDPOINTS = new Set(["/api/auth/sign-in/email"]);

function notFound() {
  return new Response("Not Found", { status: 404 });
}

export async function POST(request: Request): Promise<Response> {
  if (!PUBLIC_ENDPOINTS.has(new URL(request.url).pathname)) return notFound();
  // JSON only: a cross-site <form> can't send it, so this backs up Better Auth's origin check
  // (Better Auth itself also accepts form-encoded bodies).
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") {
    return new Response("Unsupported Media Type", { status: 415 });
  }
  return getAuth().handler(request);
}

export function GET(): Response {
  return notFound();
}
