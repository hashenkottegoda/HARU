import { describe, expect, it } from "vitest";
import { currentSectionLabel, isActivePath } from "./nav-items";

describe("isActivePath", () => {
  it("matches the dashboard only on /", () => {
    expect(isActivePath("/", "/")).toBe(true);
    expect(isActivePath("/inventory", "/")).toBe(false);
  });

  it("matches a section and its sub-pages, not look-alike paths", () => {
    expect(isActivePath("/inventory", "/inventory")).toBe(true);
    expect(isActivePath("/inventory/abc", "/inventory")).toBe(true);
    expect(isActivePath("/inventory-old", "/inventory")).toBe(false);
  });
});

describe("currentSectionLabel", () => {
  it("names the section for the top bar", () => {
    expect(currentSectionLabel("/baking/123")).toBe("Baking");
    expect(currentSectionLabel("/nowhere")).toBe("HARU Admin");
  });
});
