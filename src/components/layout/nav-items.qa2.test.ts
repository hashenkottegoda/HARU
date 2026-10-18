// QA2: M1 "Empty pages for Dashboard, Inventory, Recipes, Calculator, Baking, Reports and
// Settings" and ARCH §7.4 quick-action bar "Add stock · Calculate · Record bake". Every
// navigation target must be a real page (no dead links in the shell).
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { NAV_ITEMS, QUICK_ACTIONS, currentSectionLabel, isActivePath } from "./nav-items";

const adminDir = path.resolve(import.meta.dirname, "../../app/(admin)");
const pageFor = (href: string) => path.join(adminDir, href, "page.tsx");

describe("navigation items", () => {
  it("has exactly the seven sections from the plan, in order", () => {
    expect(NAV_ITEMS.map((i) => i.label)).toEqual([
      "Dashboard",
      "Inventory",
      "Recipes",
      "Calculator",
      "Baking",
      "Reports",
      "Settings",
    ]);
  });

  it("has the three phone quick actions from ARCH §7.4", () => {
    expect(QUICK_ACTIONS.map((i) => i.label)).toEqual(["Add stock", "Calculate", "Record bake"]);
  });

  it.each([...NAV_ITEMS, ...QUICK_ACTIONS].map((i) => [i.label, i.href]))(
    "%s links to an existing page (%s)",
    (_label, href) => {
      expect(existsSync(pageFor(href)), pageFor(href)).toBe(true);
    },
  );

  it("has unique hrefs and labels", () => {
    expect(new Set(NAV_ITEMS.map((i) => i.href)).size).toBe(NAV_ITEMS.length);
    expect(new Set(NAV_ITEMS.map((i) => i.label)).size).toBe(NAV_ITEMS.length);
  });
});

describe("isActivePath edge cases", () => {
  it("treats a trailing slash as the same section", () => {
    expect(isActivePath("/inventory/", "/inventory")).toBe(true);
  });

  it("marks exactly one nav item active for any section path", () => {
    for (const path of ["/", "/inventory/1/edit", "/baking", "/settings/oven"]) {
      expect(
        NAV_ITEMS.filter((i) => isActivePath(path, i.href)),
        path,
      ).toHaveLength(1);
    }
  });

  it("marks nothing active for an unknown path, and the top bar falls back to HARU Admin", () => {
    expect(NAV_ITEMS.filter((i) => isActivePath("/login", i.href))).toHaveLength(0);
    expect(currentSectionLabel("/login")).toBe("HARU Admin");
  });
});
