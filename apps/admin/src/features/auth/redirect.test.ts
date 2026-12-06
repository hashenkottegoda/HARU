import { describe, expect, it } from "vitest";
import { loginPath, safeRedirectPath } from "./redirect";

describe("safeRedirectPath", () => {
  it.each([
    ["/", "/"],
    ["/inventory", "/inventory"],
    ["/recipes/abc?tab=versions#v2", "/recipes/abc?tab=versions#v2"],
    ["/calculator?cookies=12&weight=70", "/calculator?cookies=12&weight=70"],
  ])("keeps the on-site path %s", (input, expected) => {
    expect(safeRedirectPath(input)).toBe(expected);
  });

  it.each([
    ["an absolute URL", "https://evil.example/"],
    ["a protocol-relative URL", "//evil.example"],
    ["a backslash trick", "/\\evil.example"],
    ["an encoded-tab trick", "/\t/evil.example"],
    ["a newline", "/inventory\n"],
    ["a javascript: URL", "javascript:alert(1)"],
    ["a relative path", "inventory"],
    ["an empty string", ""],
    ["a non-string", ["/inventory"]],
    ["undefined", undefined],
    ["the login page", "/login"],
    ["the login page with a nested next", "/login?next=https://evil.example"],
  ])("falls back to / for %s", (_label, input) => {
    expect(safeRedirectPath(input)).toBe("/");
  });

  it("normalises dot segments instead of leaving the site", () => {
    expect(safeRedirectPath("/../../etc/passwd")).toBe("/etc/passwd");
  });
});

describe("loginPath", () => {
  it("adds the deep link as an encoded next parameter", () => {
    expect(loginPath("/recipes?tab=a&b=c")).toBe("/login?next=%2Frecipes%3Ftab%3Da%26b%3Dc");
  });

  it("omits next for the dashboard and for unsafe paths", () => {
    expect(loginPath("/")).toBe("/login");
    expect(loginPath("//evil.example")).toBe("/login");
  });
});
