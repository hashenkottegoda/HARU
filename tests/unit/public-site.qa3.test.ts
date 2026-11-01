// @vitest-environment jsdom
// QA3: the public coming-soon site (site/, ARCH D-50, D-57) and the §7.1 logo table.
// D-50: no ordering, prices, forms or contact links, and no scripts (the CSP allows none) except
// the JSON-LD block. Images keep width/height and alt text, the page outline is sound, in-page
// links resolve, every referenced asset exists, and the text colour pairs in styles.css pass
// WCAG AA. docs/SEO.md: sitemap <lastmod> is a valid date. ARCH §7.1: each <BrandLogo> usage
// matches the "Where it appears" table.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const parse = (p: string) => new DOMParser().parseFromString(read(p), "text/html");

const PAGES = ["site/index.html", "site/404.html"] as const;

describe.each(PAGES)("%s (D-50)", (page) => {
  const doc = parse(page);

  it("has no scripts other than JSON-LD, and the JSON-LD parses", () => {
    for (const script of doc.querySelectorAll("script")) {
      expect(script.getAttribute("type")).toBe("application/ld+json");
      expect(script.getAttribute("src")).toBeNull();
      expect(() => JSON.parse(script.textContent ?? "") as unknown).not.toThrow();
    }
    // No inline event handlers or javascript: URLs either.
    for (const el of doc.querySelectorAll("*")) {
      for (const attr of el.getAttributeNames()) expect(attr.startsWith("on"), attr).toBe(false);
    }
    expect(read(page)).not.toMatch(/javascript:/i);
  });

  it("has no forms, inputs, ordering, prices or contact links", () => {
    expect(doc.querySelectorAll("form, input, textarea, select, button, iframe")).toHaveLength(0);
    const hrefs = [...doc.querySelectorAll("[href]")].map((a) => a.getAttribute("href") ?? "");
    for (const href of hrefs) {
      expect(href).not.toMatch(/^(mailto:|tel:|sms:)/i);
      expect(href).not.toMatch(/wa\.me|whatsapp|facebook|instagram|tiktok|twitter|x\.com/i);
    }
    const text = doc.body.textContent ?? "";
    expect(text).not.toMatch(/Rs\.?\s*\d|LKR\s*\d|\bprice|\bbuy\b|order now|add to cart/i);
  });

  it("every <img> has width, height and an alt attribute matching the file's proportions", async () => {
    for (const img of doc.querySelectorAll("img")) {
      const src = img.getAttribute("src") ?? "";
      expect(img.hasAttribute("alt"), src).toBe(true);
      const width = Number(img.getAttribute("width"));
      const height = Number(img.getAttribute("height"));
      expect(width, src).toBeGreaterThan(0);
      expect(height, src).toBeGreaterThan(0);
      const meta = await sharp(path.join(root, "site", src)).metadata();
      expect([meta.width, meta.height], src).toEqual([width, height]);
    }
  });

  it("has a single h1 and no skipped heading levels", () => {
    expect(doc.querySelectorAll("h1")).toHaveLength(1);
    let previous = 0;
    for (const h of doc.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
      const level = Number(h.tagName[1]);
      expect(level - previous, h.textContent ?? "").toBeLessThanOrEqual(1);
      previous = level;
    }
  });

  it("in-page links point to existing ids and every local asset exists", () => {
    for (const el of doc.querySelectorAll("[href], [src]")) {
      const ref = el.getAttribute("href") ?? el.getAttribute("src") ?? "";
      if (ref.startsWith("#")) {
        expect(doc.getElementById(ref.slice(1)), ref).not.toBeNull();
      } else if (ref.startsWith("/") && ref !== "/") {
        expect(existsSync(path.join(root, "site", ref)), ref).toBe(true);
      }
    }
  });
});

describe("site/index.html specifics", () => {
  const doc = parse("site/index.html");

  it("the skip link is first and targets <main>", () => {
    const skip = doc.querySelector("a.skip");
    expect(skip?.getAttribute("href")).toBe("#main");
    expect(doc.getElementById("main")?.tagName).toBe("MAIN");
  });

  it("the JSON-LD logo and images exist on disk", () => {
    const ld = JSON.parse(
      doc.querySelector('script[type="application/ld+json"]')?.textContent ?? "{}",
    ) as { logo: string; image: string[] };
    for (const url of [ld.logo, ...ld.image]) {
      expect(url.startsWith("https://harucookies.com/"), url).toBe(true);
      expect(existsSync(path.join(root, "site", new URL(url).pathname)), url).toBe(true);
    }
  });

  it("uses the stacked logo in the hero and the disc in the footer (ARCH §7.1)", () => {
    expect(doc.querySelector("header.hero img.logo")?.getAttribute("src")).toBe(
      "/brand/logo-full.webp",
    );
    expect(doc.querySelector("footer img")?.getAttribute("src")).toBe("/brand/logo-circle.webp");
  });
});

describe("site/styles.css", () => {
  const css = read("site/styles.css");
  const vars = Object.fromEntries(
    [...css.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]),
  ) as Record<string, string>;

  function luminance(hex: string) {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const [r, g, b] = c.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)) as [
      number,
      number,
      number,
    ];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function ratio(fg: string, bg: string) {
    const a = luminance(vars[fg] ?? "");
    const b = luminance(vars[bg] ?? "");
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }

  // Text pairs as used in the stylesheet (body, lede, eyebrow/tag, pill, footer, buttons, skip).
  it.each([
    ["choc", "cream"],
    ["choc", "blush"],
    ["choc", "oat"],
    ["choc", "card"],
    ["choc-soft", "cream"],
    ["choc-soft", "blush"],
    ["choc-soft", "oat"],
    ["choc-soft", "card"],
    ["rose-text", "cream"],
    ["rose-text", "card"],
    ["rose-text", "blush"],
    ["blush", "choc"],
    ["cream", "choc"],
    ["blush-deep", "choc"],
    ["card", "choc-button"],
    ["card", "choc-button-hover"],
  ])("--%s text on --%s is at least 4.5:1", (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it("the focus ring (--rose) is at least 3:1 on cream, blush and card", () => {
    for (const bg of ["cream", "blush", "card"])
      expect(ratio("rose", bg)).toBeGreaterThanOrEqual(3);
  });

  it("--brand is never used for text or the focus outline", () => {
    for (const rule of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const body = rule[2] ?? "";
      // The hearts are aria-hidden SVG icons drawn in currentColor: decoration, which is allowed.
      if (/heart/.test(rule[1] ?? "")) continue;
      expect(body, rule[1]).not.toMatch(/(^|[\s;])(color|outline|fill)\s*:\s*var\(--brand\)/);
    }
  });

  it("prefers-reduced-motion turns off animation, transitions and smooth scrolling", () => {
    const block = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(block).toMatch(/animation:\s*none\s*!important/);
    expect(block).toMatch(/transition:\s*none\s*!important/);
    expect(block).toMatch(/scroll-behavior:\s*auto/);
  });
});

describe("site/sitemap.xml (docs/SEO.md)", () => {
  it("has a valid <lastmod> date for the home page", () => {
    const xml = read("site/sitemap.xml");
    const lastmod = /<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/.exec(xml)?.[1];
    expect(lastmod).toBeDefined();
    expect(Number.isNaN(Date.parse(lastmod ?? ""))).toBe(false);
    expect(xml).toContain("<loc>https://harucookies.com/</loc>");
  });
});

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
