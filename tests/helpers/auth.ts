// Integration-test helpers for authentication. Requests go through the real Better Auth
// handler and the real haru_test database; only Next's request scope (next/headers) is faked.
import { randomUUID } from "node:crypto";
import { createAdmin } from "@/features/auth/service";
import { POST as authRoute } from "@/app/api/auth/[...all]/route";

export const ORIGIN = "http://localhost:3000";
export const PASSWORD = "correct horse battery";

/** The headers that `next/headers` returns in the current test (see mockNextHeaders). */
export const requestHeaders = { current: new Headers() };

/** Use with: vi.mock("next/headers", () => mockNextHeaders()). */
export function mockNextHeaders() {
  return {
    headers: async () => requestHeaders.current,
    cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
  };
}

/** A unique client IP per call, so Better Auth's per-IP limiter doesn't couple tests. */
let ipCounter = 0;
export function nextTestIp(): string {
  ipCounter += 1;
  return `198.51.100.${ipCounter % 250}`;
}

export async function newAdmin(overrides: { name?: string; email?: string } = {}) {
  const email = overrides.email ?? `admin-${randomUUID()}@haru.test`;
  const result = await createAdmin({
    name: overrides.name ?? "Test Admin",
    email,
    password: PASSWORD,
  });
  if (!result.ok) throw new Error(`createAdmin failed: ${result.code}`);
  return { id: result.data.userId, email };
}

/** POSTs to the sign-in route handler exactly like the login form does. */
export async function postSignIn(
  body: unknown,
  { ip = nextTestIp(), path = "/api/auth/sign-in/email" } = {},
): Promise<Response> {
  return authRoute(
    new Request(`${ORIGIN}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": ip },
      body: JSON.stringify(body),
    }),
  );
}

/** Signs in and returns the Cookie header value for later requests. */
export async function signIn(email: string, password = PASSWORD): Promise<string> {
  const response = await postSignIn({ email, password });
  if (!response.ok) throw new Error(`sign-in failed with ${response.status}`);
  const cookies = response.headers.getSetCookie().map((c) => c.split(";")[0]);
  return cookies.join("; ");
}

/** Makes the next requireAdmin()/getAdmin() call see this Cookie header (or none). */
export function useCookie(cookie: string | null) {
  requestHeaders.current = new Headers(cookie ? { cookie } : {});
}

/** The URL a Next.js redirect() error points at, or null for any other error. */
export function redirectTarget(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("digest" in error)) return null;
  const digest = String(error.digest);
  if (!digest.startsWith("NEXT_REDIRECT")) return null;
  return digest.split(";")[2] ?? null;
}
