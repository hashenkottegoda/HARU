import { expect, test } from "@playwright/test";

test.describe("brand assets", () => {
  test.skip(({ viewport }) => viewport?.width !== 1280, "viewport-independent; run once");

  test("favicon and app icons are served from the logo", async ({ page, request }) => {
    await page.goto("/");
    const head = page.locator("head");
    await expect(head.locator('link[rel="icon"][href*="favicon.ico"]')).toHaveCount(1);
    await expect(head.locator('link[rel="icon"][href*="icon.png"]')).toHaveCount(1);
    await expect(head.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);

    for (const [path, type] of [
      ["/favicon.ico", "image/x-icon"],
      ["/icon.png", "image/png"],
      ["/apple-icon.png", "image/png"],
      ["/brand/icon-192.png", "image/png"],
      ["/manifest.webmanifest", "application/manifest+json"],
    ] as const) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      expect(response.headers()["content-type"], path).toContain(type);
    }
  });

  test("security headers are set", async ({ request }) => {
    const response = await request.get("/");
    const headers = response.headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["x-powered-by"]).toBeUndefined();
  });

  test("fonts load and Nunito supports tabular figures", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    const result = await page.evaluate(() => {
      const body = getComputedStyle(document.body).fontFamily;
      const h1 = document.querySelector("h1");
      const heading = h1 ? getComputedStyle(h1).fontFamily : "";
      const measure = (text: string) => {
        const span = document.createElement("span");
        span.textContent = text;
        span.style.fontVariantNumeric = "tabular-nums";
        span.style.fontSize = "32px";
        document.body.append(span);
        const width = span.getBoundingClientRect().width;
        span.remove();
        return width;
      };
      return { body, heading, ones: measure("1111111111"), zeros: measure("0000000000") };
    });
    expect(result.body.toLowerCase()).toContain("nunito");
    expect(result.heading.toLowerCase()).toContain("fredoka");
    // With tabular figures every digit has the same advance width.
    expect(Math.abs(result.ones - result.zeros)).toBeLessThan(0.5);
  });
});
