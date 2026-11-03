// The public site (web/, ARCH D-50, D-58, D-59), against the built static export.
// - Every page: axe clean and no sideways scroll at all four widths, one h1 and no skipped
//   heading levels, images with alt and their files' real proportions, every local asset and
//   in-page link resolves, no forms (the reel's pause button is the one button), and no ordering
//   or prices (D-50).
// - /connect/ is the one page with contact links (D-58); the home page has none.
// - The reel is muted, looping and inline, and keeps playing (same element, time still running)
//   when moving between the pages (D-59). Its button pauses and plays it (WCAG 2.2.2); with
//   reduced motion it waits, paused, for the button (D-60).
import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow } from "../e2e/helpers";

const PAGES = ["/", "/connect/"] as const;

async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

for (const path of PAGES) {
  test.describe(`${path}`, () => {
    test("passes axe and never scrolls sideways", async ({ page }, testInfo) => {
      await open(page, path);
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page, testInfo);
    });

    test("has its canonical URL and the full link preview (Open Graph)", async ({ page }) => {
      await open(page, path);
      const url = `https://harucookies.com${path}`;
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", url);
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", url);
      for (const [property, content] of [
        ["og:image", "https://harucookies.com/images/og.jpg"],
        ["og:site_name", "HARU Cookies"],
        ["og:type", "website"],
        ["og:locale", "en_LK"],
      ] as const)
        await expect(page.locator(`meta[property="${property}"]`), property).toHaveAttribute(
          "content",
          content,
        );
    });

    test("has a sound outline, no forms and no ordering or prices", async ({ page }) => {
      await open(page, path);
      await expect(page.locator("h1")).toHaveCount(1);
      const levels = await page
        .locator("h1, h2, h3, h4, h5, h6")
        .evaluateAll((hs) => hs.map((h) => Number(h.tagName[1])));
      levels.reduce((prev, level) => {
        expect(level - prev, `heading levels ${levels.join(",")}`).toBeLessThanOrEqual(1);
        return level;
      }, 0);
      await expect(
        page.locator("form, input, textarea, select, iframe, button:not(.reel-toggle)"),
      ).toHaveCount(0);
      const text = (await page.locator("body").textContent()) ?? "";
      expect(text).not.toMatch(/Rs\.?\s*\d|LKR\s*\d|\bprice|\bbuy\b|order now|add to cart/i);
    });

    test("images keep alt text and their files' proportions; assets and anchors resolve", async ({
      page,
      request,
    }) => {
      await open(page, path);
      const imgs = await page.locator("img").evaluateAll((list) =>
        list.map((i) => ({
          src: i.getAttribute("src") ?? "",
          alt: i.getAttribute("alt"),
          w: Number(i.getAttribute("width")),
          h: Number(i.getAttribute("height")),
          nw: (i as HTMLImageElement).naturalWidth,
          nh: (i as HTMLImageElement).naturalHeight,
        })),
      );
      for (const img of imgs) {
        expect(img.alt, img.src).not.toBeNull();
        expect(img.w * img.h, img.src).toBeGreaterThan(0);
        // Lazy images may not have loaded yet; check those against the file itself.
        if (img.nw === 0) {
          const res = await request.get(img.src);
          expect(res.ok(), img.src).toBe(true);
        } else {
          expect(Math.abs(img.nw / img.nh - img.w / img.h), img.src).toBeLessThan(0.01);
        }
      }
      const refs = await page
        .locator("[href], [src]")
        .evaluateAll((els) =>
          els.map((e) => e.getAttribute("href") ?? e.getAttribute("src") ?? ""),
        );
      for (const ref of refs) {
        if (ref.startsWith("#")) {
          await expect(page.locator(`[id="${ref.slice(1)}"]`), ref).toHaveCount(1);
        } else if (ref.startsWith("/")) {
          expect((await request.get(ref)).ok(), ref).toBe(true);
        }
      }
    });
  });
}

test("the home page has no contact links (D-50), and its JSON-LD parses with real assets", async ({
  page,
  request,
}) => {
  await open(page, "/");
  for (const href of await page
    .locator("[href]")
    .evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""))) {
    expect(href).not.toMatch(/^(mailto:|tel:|sms:)/i);
    expect(href).not.toMatch(/wa\.me|whatsapp|facebook|instagram|tiktok|twitter|x\.com/i);
  }
  const ld = JSON.parse(
    (await page.locator('script[type="application/ld+json"]').textContent()) ?? "{}",
  ) as { "@type": string; logo: string; image: string[] };
  expect(ld["@type"]).toBe("Bakery");
  for (const url of [ld.logo, ...ld.image]) {
    expect(url.startsWith("https://harucookies.com/"), url).toBe(true);
    expect((await request.get(new URL(url).pathname)).ok(), url).toBe(true);
  }
});

test("/connect/ links to the same contacts as the email signature (D-58)", async ({ page }) => {
  await open(page, "/connect/");
  const hrefs = await page
    .locator(".content a")
    .evaluateAll((els) => els.map((e) => e.getAttribute("href")));
  expect(hrefs).toEqual([
    "https://www.instagram.com/harucookies.co/",
    "https://www.facebook.com/harucookies.co",
    "https://wa.me/94774488163",
    "/",
    "tel:+94774488163",
    "mailto:orders@harucookies.com",
  ]);
  for (const name of [/Instagram/, /Facebook/, /WhatsApp/, /website/, /Call us/, /Email us/])
    await expect(page.getByRole("link", { name })).toBeVisible();
});

test("the header carries the logo on every page, linking home", async ({ page }) => {
  for (const path of [...PAGES, "/no-such-page/"]) {
    await page.goto(path);
    const brand = page.locator("header.topbar a.brand");
    await expect(brand).toHaveAttribute("href", "/");
    await expect(brand).toContainText(/HARU\s*Cookies/);
    await expect(brand.locator("img")).toHaveAttribute("src", "/brand/mark.webp");
    await expect(page.locator("footer img")).toHaveAttribute("src", "/brand/logo-circle.webp");
  }
});

test("an unknown address shows the 404 page", async ({ page }) => {
  const res = await page.goto("/no-such-page/");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("This cookie crumbled");
  await expect(page.getByRole("link", { name: "Back to HARU Cookies" })).toBeVisible();
});

test("the reel plays muted, looping and inline, hidden from screen readers", async ({ page }) => {
  await open(page, "/connect/");
  const reel = page.locator(".reel");
  for (const part of ["video", ".reel-tag"])
    await expect(reel.locator(part)).toHaveAttribute("aria-hidden", "true");
  const video = reel.locator("video");
  for (const attr of ["autoplay", "muted", "loop", "playsinline", "poster"])
    await expect(video).toHaveAttribute(attr, /.*/);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0.3);
});

test("the reel keeps playing when moving between the pages (D-59)", async ({ page }) => {
  await open(page, "/connect/");
  const video = page.locator(".reel video");
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(1);
  await video.evaluate((v: HTMLVideoElement) => {
    v.dataset.probe = "same-element";
  });
  const before = await video.evaluate((v: HTMLVideoElement) => v.currentTime);

  await page.getByRole("link", { name: /Visit our website/ }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Something sweet");
  const onHome = await video.evaluate((v: HTMLVideoElement) => ({
    probe: v.dataset.probe,
    time: v.currentTime,
    paused: v.paused,
  }));
  expect(onHome.probe).toBe("same-element");
  expect(onHome.paused).toBe(false);
  // Still running from where it was (not restarted). It loops every ~14 s, so allow a wrap.
  expect(onHome.time > before || onHome.time < 1).toBe(true);

  await page.getByRole("link", { name: "Contact Us" }).click();
  await expect(page).toHaveURL(/\/connect\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello there");
  expect(await video.evaluate((v: HTMLVideoElement) => v.dataset.probe)).toBe("same-element");
  await expect(page.locator(".foot-line")).toContainText("our story");
});

test("the reel's button pauses and plays it (WCAG 2.2.2)", async ({ page }) => {
  await open(page, "/connect/");
  const video = page.locator(".reel video");
  const pause = page.getByRole("button", { name: "Pause the video" });
  await expect(pause).toBeVisible();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);
  await pause.click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await page.getByRole("button", { name: "Play the video" }).click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("the reel waits, paused on its poster, until the visitor presses play", async ({ page }) => {
    for (const path of PAGES) {
      await open(page, path);
      const video = page.locator(".reel video");
      await expect(page.getByRole("button", { name: "Play the video" })).toBeVisible();
      await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
      expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBe(0);
    }
    await page.getByRole("button", { name: "Play the video" }).click();
    await expect
      .poll(() => page.locator(".reel video").evaluate((v: HTMLVideoElement) => v.paused))
      .toBe(false);
  });

  test.describe("without scripts", () => {
    test.use({ javaScriptEnabled: false });
    test("the still replaces the video", async ({ page }) => {
      await page.goto("/connect/");
      await expect(page.locator(".reel video")).toBeHidden();
      await expect(page.locator(".reel .reel-still")).toBeVisible();
    });
  });
});
