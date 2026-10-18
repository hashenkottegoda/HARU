// QA2: ARCH §7.2 colour tokens. The values below are copied by hand from the ARCH table (not
// from globals.css), and every text/background pair is re-checked against WCAG 2.2 AA with an
// independent contrast calculation: 4.5:1 for text, 3:1 for non-text (input borders, focus ring).
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND_BACKGROUND, BRAND_PINK } from "@/lib/brand";

const css = readFileSync(
  path.resolve(import.meta.dirname, "../../src/app/globals.css"),
  "utf8",
).toLowerCase();

const ARCH_TOKENS: Record<string, string> = {
  background: "#fff8f5",
  foreground: "#3b0a0f",
  card: "#ffffff",
  popover: "#ffffff",
  primary: "#d81b55",
  "primary-hover": "#c2185b",
  "primary-foreground": "#ffffff",
  "primary-strong": "#b0124a",
  brand: "#fb2562",
  secondary: "#fde4ea",
  muted: "#fde4ea",
  "muted-foreground": "#7a4a50",
  accent: "#f9c3cc",
  "accent-foreground": "#3b0a0f",
  border: "#f0cdd4",
  input: "#a8737e",
  ring: "#fb2562",
  destructive: "#9f2d1f",
  "destructive-foreground": "#ffffff",
  success: "#1b5e20",
  "success-bg": "#e3f1e4",
  warning: "#8a5a00",
  "warning-bg": "#fbe3b8",
  cookie: "#c8843a",
};

function rootValue(name: string): string | undefined {
  const root = css.match(/:root\s*{([^}]*)}/)?.[1] ?? "";
  return root.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1]?.trim();
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = channels.map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const t = (name: string) => ARCH_TOKENS[name] ?? "";

describe("colour tokens", () => {
  it.each(Object.entries(ARCH_TOKENS))("--%s is %s as in ARCH §7.2", (name, value) => {
    expect(rootValue(name)).toBe(value);
  });

  it.each(Object.keys(ARCH_TOKENS))("--%s is exposed to Tailwind through @theme inline", (name) => {
    expect(css).toContain(`--color-${name}: var(--${name});`);
  });

  it("lib/brand.ts matches the CSS tokens it mirrors", () => {
    expect(BRAND_BACKGROUND.toLowerCase()).toBe(t("background"));
    expect(BRAND_PINK.toLowerCase()).toBe(t("brand"));
  });

  it.each([
    ["foreground", "background"],
    ["foreground", "card"],
    ["primary-foreground", "primary"],
    ["primary-foreground", "primary-hover"],
    ["primary", "background"],
    ["primary", "card"],
    ["primary-strong", "secondary"],
    ["primary-strong", "accent"],
    ["muted-foreground", "background"],
    ["muted-foreground", "muted"],
    ["muted-foreground", "card"],
    ["accent-foreground", "accent"],
    ["destructive-foreground", "destructive"],
    ["destructive", "background"],
    ["destructive", "card"],
    ["success", "success-bg"],
    ["warning", "warning-bg"],
  ])("text %s on %s is at least 4.5:1", (fg, bg) => {
    expect(contrast(t(fg), t(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ["input", "background"],
    ["input", "card"],
    ["ring", "background"],
    ["ring", "card"],
  ])("non-text %s on %s is at least 3:1", (fg, bg) => {
    expect(contrast(t(fg), t(bg))).toBeGreaterThanOrEqual(3);
  });

  it("the logo pink fails small white text, which is why primary differs (D-12)", () => {
    expect(contrast("#ffffff", t("brand"))).toBeLessThan(4.5);
    expect(contrast("#ffffff", t("primary"))).toBeGreaterThanOrEqual(4.5);
  });
});
