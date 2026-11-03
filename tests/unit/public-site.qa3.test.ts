// QA3: the public site's sources (web/, ARCH D-50, D-58, D-59) and the §7.1 logo table.
// The pages themselves (outline, images, assets, contacts, the reel) are checked against the
// built export in tests/e2e-site/public-site.spec.ts. Here: the stylesheet's text pairs pass
// WCAG AA, the CSP allows only the site's own files, the sitemap is sound, every asset the
// sources name exists, and each <BrandLogo> usage matches the ARCH §7.1 table.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

const SOURCES = [
  "web/app/layout.tsx",
  "web/app/page.tsx",
  "web/app/connect/page.tsx",
  "web/app/not-found.tsx",
  "web/components/Header.tsx",
  "web/components/Reel.tsx",
  "web/components/Footer.tsx",
  "web/lib/seo.ts",
] as const;

describe("public site sources (web/)", () => {
  it.each(SOURCES)("%s names only assets that exist in web/public", (file) => {
    const refs = [...read(file).matchAll(/["'`(](\/(?:images|video|brand)\/[^"'`)\s]+)/g)].map(
      (m) => m[1] ?? "",
    );
    for (const ref of refs) expect(existsSync(path.join(root, "web/public", ref)), ref).toBe(true);
  });

  it("the reel lives in the root layout, so navigation never remounts it (D-59)", () => {
    const layout = read("web/app/layout.tsx");
    expect(layout).toMatch(/<Reel \/>/);
    for (const page of ["web/app/page.tsx", "web/app/connect/page.tsx"])
      expect(read(page)).not.toMatch(/<Reel\b|<video\b/);
    // `muted` must be in the served HTML, or phones won't autoplay: the markup is static HTML.
    expect(read("web/components/Reel.tsx")).toMatch(
      /<video[^>]*\bautoplay muted loop playsinline\b/,
    );
  });

  it("is a static export with folder URLs (the QR code encodes /connect/)", () => {
    const config = read("web/next.config.ts");
    expect(config).toMatch(/output:\s*"export"/);
    expect(config).toMatch(/trailingSlash:\s*true/);
  });
});

describe("the public site's CSP (deploy/haru.caddy)", () => {
  const csp =
    /harucookies\.com \{[^}]*Content-Security-Policy "([^"]+)"/.exec(
      read("deploy/haru.caddy"),
    )?.[1] ?? "";
  const directives = Object.fromEntries(
    csp.split(";").map((d) => {
      const [name = "", ...values] = d.trim().split(/\s+/);
      return [name, values];
    }),
  ) as Record<string, string[]>;

  it("allows only the site's own origin: no other host, no eval", () => {
    expect(csp).not.toMatch(/https?:|\*|'unsafe-eval'|data:|blob:/);
    expect(directives["default-src"]).toEqual(["'none'"]);
    for (const name of [
      "script-src",
      "style-src",
      "img-src",
      "media-src",
      "font-src",
      "connect-src",
    ])
      expect(directives[name], name).toContain("'self'");
  });

  it("keeps forms, <base> and framing shut", () => {
    expect(directives["form-action"]).toEqual(["'none'"]);
    expect(directives["base-uri"]).toEqual(["'none'"]);
    expect(directives["frame-ancestors"]).toEqual(["'none'"]);
  });
});

describe("web/public/sitemap.xml (docs/SEO.md)", () => {
  const xml = read("web/public/sitemap.xml");
  it("lists both pages with valid <lastmod> dates", () => {
    expect(xml).toContain("<loc>https://harucookies.com/</loc>");
    expect(xml).toContain("<loc>https://harucookies.com/connect/</loc>");
    for (const m of xml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g))
      expect(Number.isNaN(Date.parse(m[1] ?? "")), m[1]).toBe(false);
  });
  it("robots.txt points at it", () => {
    expect(read("web/public/robots.txt")).toContain("Sitemap: https://harucookies.com/sitemap.xml");
  });
});

// The stylesheet's text pairs (fg, bg) and focus-ring colour: the site's pink palette (D-58),
// trialled on the public site before the app.
const SHEETS = [
  {
    sheet: "web/app/globals.css",
    ring: "pink",
    pairs: [
      ["ink", "cream"],
      ["ink", "card"],
      ["ink", "blush"],
      ["ink", "biscuit-soft"],
      ["ink-soft", "cream"],
      ["ink-soft", "card"],
      ["ink-soft", "blush"],
      ["ink-soft", "biscuit-soft"],
      ["pink-text", "cream"],
      ["pink-text", "card"],
      ["pink-text", "blush"],
      ["pink-text", "biscuit-soft"],
      ["rose-text", "cream"],
      ["choc", "cream"],
      ["pink", "cream"],
      ["card", "pink"],
      ["card", "pink-hover"],
      ["ink", "rose"],
      ["card", "ink"],
      ["cream", "ink"],
      ["blush", "ink"],
      ["blush-deep", "ink"],
    ],
  },
] as const;

describe.each(SHEETS)("$sheet", ({ sheet, ring, pairs }) => {
  const css = read(sheet);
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
  it.each(pairs.map(([fg, bg]) => [fg, bg] as [string, string]))(
    "--%s text on --%s is at least 4.5:1",
    (fg, bg) => {
      expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("the focus ring is at least 3:1 on cream, blush and card", () => {
    for (const bg of ["cream", "blush", "card"]) expect(ratio(ring, bg)).toBeGreaterThanOrEqual(3);
  });

  it("the raw logo rose (--rose, 2.87:1) is never used for text or the focus outline", () => {
    for (const rule of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const body = rule[2] ?? "";
      // The hearts are aria-hidden SVG icons drawn in currentColor: decoration, which is allowed.
      if (/heart/.test(rule[1] ?? "")) continue;
      expect(body, rule[1]).not.toMatch(/(^|[\s;])(color|outline|fill)\s*:\s*var\(--rose\)/);
    }
  });

  it("prefers-reduced-motion turns off animation, transitions and smooth scrolling", () => {
    const block = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(block).toMatch(/animation:\s*none\s*!important/);
    expect(block).toMatch(/transition:\s*none\s*!important/);
    expect(block).toMatch(/scroll-behavior:\s*auto/);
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
