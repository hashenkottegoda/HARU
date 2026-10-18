// Security review (M1): open redirect through `/login?next=` (ARCH §9: "validated by
// safeRedirectPath, so it can't be an open redirect"). safeRedirectPath rejects "//" on the
// raw input but then returns the URL parser's *normalised* path, and dot segments can
// normalise "/.//evil.example" into "//evil.example". Both sinks then leave the site:
//   - src/app/(auth)/login/page.tsx: redirect(destination) for an already signed-in admin;
//   - LoginForm: window.location.assign(next) right after a successful sign-in.
// Expected to FAIL until safeRedirectPath re-checks the normalised path.
import { describe, expect, it } from "vitest";
import { loginPath, safeRedirectPath } from "./redirect";

const APP = "http://localhost:3000";

describe("safeRedirectPath output stays on the site (security)", () => {
  it.each([
    "/.//evil.example",
    "/a/..//evil.example",
    "/%2e//evil.example",
    "/x/../..//evil.example/login?next=/",
  ])("%j", (value) => {
    const out = safeRedirectPath(value);
    // What window.location.assign / a Location header would resolve it to.
    expect(new URL(out, APP).origin).toBe(APP);
    expect(out.startsWith("//")).toBe(false);
  });

  it("the output is a fixed point (re-validating it gives the same path)", () => {
    for (const value of ["/.//evil.example", "/inventory", "/recipes/a?tab=b#c"]) {
      const out = safeRedirectPath(value);
      expect(safeRedirectPath(out)).toBe(out);
    }
  });

  it("loginPath never carries an off-site next", () => {
    const next = new URL(loginPath("/.//evil.example"), APP).searchParams.get("next");
    expect(new URL(next ?? "/", APP).origin).toBe(APP);
  });
});
