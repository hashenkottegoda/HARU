// The public site's sources (ARCH D-50, D-58, D-59). The pages themselves (outline, images,
// assets, contacts, the reel) are checked in the browser by tests/e2e/public-site.spec.ts. Here:
// the stylesheet's text pairs pass WCAG AA, the CSP allows only the site's own files, the sitemap
// is sound and every asset the sources name exists.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, cspDirectives, securityHeaders } from "@/lib/security-headers";

const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

const SOURCES = [
  "src/app/layout.tsx",
  "src/app/page.tsx",
  "src/app/connect/page.tsx",
  "src/app/not-found.tsx",
  "src/components/Header.tsx",
  "src/components/Reel.tsx",
  "src/components/Footer.tsx",
  "src/lib/seo.ts",
] as const;

describe("public site sources", () => {
  it.each(SOURCES)("%s names only assets that exist in public/", (file) => {
    const refs = [...read(file).matchAll(/["'`(](\/(?:images|video|brand)\/[^"'`)\s]+)/g)].map(
      (m) => m[1] ?? "",
    );
    for (const ref of refs) expect(existsSync(path.join(root, "public", ref)), ref).toBe(true);
  });

  it("the reel lives in the root layout, so navigation never remounts it (D-59)", () => {
    const layout = read("src/app/layout.tsx");
    expect(layout).toMatch(/<Reel \/>/);
    for (const page of ["src/app/page.tsx", "src/app/connect/page.tsx"])
      expect(read(page)).not.toMatch(/<Reel\b|<video\b/);
    // `muted` must be in the served HTML, or phones won't autoplay: the markup is static HTML.
    expect(read("src/components/Reel.tsx")).toMatch(
      /<video[^>]*\bautoplay muted loop playsinline\b/,
    );
  });

  it("keeps folder URLs (the printed QR code encodes /connect/)", () => {
    expect(read("next.config.ts")).toMatch(/trailingSlash:\s*true/);
  });
});

describe("the public site's CSP (src/lib/security-headers.ts)", () => {
  const csp = contentSecurityPolicy(false);
  const directives = cspDirectives(false);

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

  it("lets forms post only to this site, and keeps <base> and framing shut", () => {
    expect(directives["form-action"]).toEqual(["'self'"]);
    expect(directives["base-uri"]).toEqual(["'none'"]);
    expect(directives["frame-ancestors"]).toEqual(["'none'"]);
  });

  it("allows eval only in development, for the error overlay", () => {
    expect(cspDirectives(true)["script-src"]).toContain("'unsafe-eval'");
  });

  it("is sent with nosniff, no framing and a strict referrer on every response", () => {
    const headers = Object.fromEntries(securityHeaders(false).map((h) => [h.key, h.value]));
    expect(headers["Content-Security-Policy"]).toBe(csp);
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
  });
});

describe("public/sitemap.xml (docs/SEO.md)", () => {
  const xml = read("public/sitemap.xml");
  it("lists both pages with valid <lastmod> dates", () => {
    expect(xml).toContain("<loc>https://harucookies.com/</loc>");
    expect(xml).toContain("<loc>https://harucookies.com/connect/</loc>");
    for (const m of xml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g))
      expect(Number.isNaN(Date.parse(m[1] ?? "")), m[1]).toBe(false);
  });
  it("robots.txt points at it", () => {
    expect(read("public/robots.txt")).toContain("Sitemap: https://harucookies.com/sitemap.xml");
  });
});

// The stylesheet's text pairs (fg, bg) and focus-ring colour: the site's pink palette (D-58),
// trialled on the public site before the app.
const SHEETS = [
  {
    sheet: "src/app/globals.css",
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
