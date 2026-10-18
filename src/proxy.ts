import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { loginPath } from "@/features/auth/redirect";
import { hasMalformedId } from "@/lib/route-ids";

// Convenience only (ARCHITECTURE §9): sends signed-out visitors to /login and keeps the deep
// link. It checks that a session cookie exists, not that it is valid. Every page, action and
// route handler still calls requireAdmin() on the server.
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (getSessionCookie(request)) {
    // A real 404 status for ids that can't exist; streamed pages can only send a soft 404.
    if (hasMalformedId(pathname)) {
      return NextResponse.rewrite(new URL("/_not-found", request.url), { status: 404 });
    }
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ message: "Sign in required." }, { status: 401 });
  }
  return NextResponse.redirect(new URL(loginPath(`${pathname}${search}`), request.url));
}

export const config = {
  matcher: [
    // Everything except the login page, Better Auth's endpoint, Next.js assets and the files
    // the login page itself needs (logo, icons, manifest).
    "/((?!login(?:/|$)|api/auth/|_next/static/|_next/image|brand/|favicon\\.ico$|icon\\.png$|apple-icon\\.png$|manifest\\.webmanifest$).*)",
  ],
};
