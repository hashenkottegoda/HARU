// QA3: open-redirect vectors for the post-sign-in `next` parameter (ARCH §9: "validated by
// safeRedirectPath, so it can't be an open redirect"). The expectation is derived from the
// requirement, not the implementation: whatever safeRedirectPath returns, resolving it against
// the app's origin must stay on the app's origin, and it must never be protocol-relative.
import { describe, expect, it } from "vitest";
import { loginPath, safeRedirectPath } from "./redirect";

const APP = "http://127.0.0.1:3100";

function staysOnSite(value: unknown) {
  const out = safeRedirectPath(value);
  expect(out.startsWith("/"), `${JSON.stringify(value)} → ${out}`).toBe(true);
  expect(out.startsWith("//"), `${JSON.stringify(value)} → ${out} is protocol-relative`).toBe(
    false,
  );
  expect(new URL(out, APP).origin, `${JSON.stringify(value)} → ${out}`).toBe(APP);
}

describe("safeRedirectPath never leaves the site (QA3)", () => {
  // Dot segments are removed by the URL parser, which can turn "/./" + "/host" into "//host".
  it.each([
    "/.//evil.example",
    "/..//evil.example",
    "/a/..//evil.example",
    "/%2e//evil.example",
    "/%2E%2E//evil.example",
    "/.//evil.example/path?x=1",
    "/././/evil.example",
  ])("dot-segment trick %j", (value) => {
    staysOnSite(value);
  });

  it.each([
    "https:evil.example",
    "http:/evil.example",
    "/ /evil.example",
    "/%5C%5Cevil.example",
    "/%2F%2Fevil.example",
    "/@evil.example",
    "/ /evil.example",
    "\\\\evil.example",
    "/ /evil.example",
  ])("other trick %j", (value) => {
    staysOnSite(value);
  });

  it("loginPath never builds a next that points off-site", () => {
    const next = new URL(loginPath("/.//evil.example"), APP).searchParams.get("next");
    if (next !== null) staysOnSite(next);
  });

  it("keeps long but legitimate deep links intact", () => {
    const path = `/calculator?cookies=12&weight=70&note=${"a".repeat(500)}`;
    expect(safeRedirectPath(path)).toBe(path);
  });
});
