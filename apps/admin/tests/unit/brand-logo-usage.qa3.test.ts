// QA3: each <BrandLogo> usage in the admin matches the ARCH §7.1 logo table.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

describe("<BrandLogo> usages match ARCH §7.1", () => {
  it.each([
    ["src/app/(auth)/login/page.tsx", "stacked", "xl"],
    ["src/app/not-found.tsx", "stacked", "xl"],
    ["src/components/layout/LoadingSplash.tsx", "stacked", "xl"],
    ["src/components/layout/AppShell.tsx", "mark", "sm"],
    ["src/components/layout/NavDrawer.tsx", "mark", "sm"],
    ["src/components/data/EmptyState.tsx", "mark", "md"],
    ["src/features/calculator/components/PrintSheet.tsx", "mark", "md"],
  ])("%s uses variant=%s size=%s", (file, variant, size) => {
    const usages = [...read(file).matchAll(/<BrandLogo\b([^>]*)\/>/g)].map((m) => m[1] ?? "");
    expect(usages.length).toBeGreaterThan(0);
    for (const props of usages) {
      expect(props).toContain(`variant="${variant}"`);
      expect(props).toContain(`size="${size}"`);
    }
  });

  it("the sidebar, rail, drawer and print sheet are decorative (name printed beside them)", () => {
    for (const file of [
      "src/components/layout/NavDrawer.tsx",
      "src/features/calculator/components/PrintSheet.tsx",
    ]) {
      expect(read(file)).toMatch(/<BrandLogo[^>]*decorative/);
    }
    const shell = [...read("src/components/layout/AppShell.tsx").matchAll(/<BrandLogo[^>]*\/>/g)];
    // Sidebar and rail are decorative; the phone top bar has no visible name beside it.
    expect(shell.map((m) => m[0].includes("decorative"))).toEqual([true, true, false]);
  });
});
