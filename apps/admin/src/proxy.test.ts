import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "./proxy";

const request = (path: string, cookie?: string) =>
  new NextRequest(`http://localhost:3000${path}`, cookie ? { headers: { cookie } } : undefined);

describe("proxy (UX redirect only; pages and actions still call requireAdmin)", () => {
  it("sends a signed-out visitor to /login and keeps the deep link", () => {
    const response = proxy(request("/recipes?tab=versions"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Frecipes%3Ftab%3Dversions",
    );
  });

  it("sends the dashboard to /login without a next parameter", () => {
    expect(proxy(request("/")).headers.get("location")).toBe("http://localhost:3000/login");
  });

  it("answers 401 JSON for API routes instead of redirecting", async () => {
    const response = proxy(request("/api/reports/export"));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ message: "Sign in required." });
  });

  it.each(["better-auth.session_token=abc", "__Secure-better-auth.session_token=abc"])(
    "lets a request with a session cookie through (%s)",
    (cookie) => {
      const response = proxy(request("/inventory", cookie));
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-next")).toBe("1");
    },
  );

  it("answers a real 404 for a signed-in request with a malformed id (M3)", () => {
    const response = proxy(request("/inventory/does-not-exist", "better-auth.session_token=abc"));
    expect(response.status).toBe(404);
    expect(response.headers.get("x-middleware-rewrite")).toBe("http://localhost:3000/_not-found");
    const valid = proxy(
      request("/inventory/01a14f16-fa63-754b-a04a-f9a039c5bf2a", "better-auth.session_token=abc"),
    );
    expect(valid.headers.get("x-middleware-next")).toBe("1");
  });

  it("still sends a signed-out visitor with a malformed id to /login", () => {
    expect(proxy(request("/inventory/does-not-exist")).status).toBe(307);
  });

  it("excludes the login page, the auth endpoint and public assets from the matcher", () => {
    const [source = ""] = config.matcher;
    const matcher = new RegExp(`^${source}$`);
    for (const path of ["/", "/inventory", "/settings", "/login-help", "/api/other"]) {
      expect(matcher.test(path), path).toBe(true);
    }
    for (const path of [
      "/login",
      "/api/auth/sign-in/email",
      "/_next/static/chunk.js",
      "/brand/logo-512.png",
      "/favicon.ico",
      "/icon.png",
      "/apple-icon.png",
      "/manifest.webmanifest",
    ]) {
      expect(matcher.test(path), path).toBe(false);
    }
  });
});
