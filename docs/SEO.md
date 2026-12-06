# HARU Cookies: SEO

How the public site at **https://harucookies.com** is set up to be found on Google, what
the owner set up in Google's tools, how to check progress, and what to do next. Hosting and
deployment: `docs/DEPLOYMENT.md`. Why the site exists and how it's kept apart from the admin:
ARCH D-50, D-59 and D-62 (it's the Next.js app in `apps/web/`; pages without data are prerendered
at build time).

## 1. What's in place

### On the website (`apps/web/`)

| What | Where | Why |
|---|---|---|
| Page title: "Haru Cookies \| Premium Cookies in Colombo, Sri Lanka" (2026-11-05, the owner's wording) | `metadata` in `apps/web/src/app/page.tsx` (each page sets its own) | The blue headline in Google results and the browser tab |
| Description: "Premium home-baked cookies in Colombo, Sri Lanka: classic chocolate chip, …" (the page's lede stays the visible tagline) | `META_DESCRIPTION` in `apps/web/src/app/page.tsx` (written as `<meta name="description">`) | The grey text under the headline (Google may rewrite it per search) |
| Share preview: same title and description, plus a 1200×630 image | `og:*` and `twitter:card` tags (shared ones in `apps/web/src/app/layout.tsx`), `apps/web/public/images/og.jpg` | What WhatsApp, Facebook and others show when the link is shared |
| Business data: `Bakery` with name and alternate names (Haru, HARU), logo, images, Colombo and Sri Lanka, LKR, the Instagram and Facebook pages (`sameAs`) and the three flavours | `<script type="application/ld+json">` in `apps/web/src/app/page.tsx` | Lets Google understand the business and its products |
| One address: `www` and `http` redirect to `https://harucookies.com/`, plus a canonical tag | `deploy/haru.caddy`, `<link rel="canonical">` (`alternates.canonical` in each page's `metadata`) | Google counts one site, not four |
| `robots.txt` (everything allowed) and `sitemap.xml` (the home page and /connect/) | `apps/web/public/robots.txt`, `apps/web/public/sitemap.xml` | Tells Google it may index the site and where the pages are |
| Fast, mobile-friendly page | Prerendered HTML that works without JavaScript, WebP images of 60–170 KB with sizes set and lazy-loaded below the fold, a 2.2 MB reel with a small poster, fonts self-hosted | Speed and mobile use are ranking factors |
| Alt text on every image, one `h1`, sections with `h2`/`h3` | `apps/web/src/app/page.tsx` | Accessibility, and Google reads it as content |
| A thank-you page for the card's QR code, with social and contact links (ARCH D-58) | `apps/web/src/app/connect/page.tsx`, in the sitemap | Customers who scan the card can follow and message HARU in one tap |
| A real 404 page marked `noindex` | `apps/web/src/app/not-found.tsx` | Broken links land somewhere useful and aren't indexed |
| Admin hidden from Google | The app's `noindex` plus `X-Robots-Tag: noindex, nofollow` on `admin.harucookies.com` | Business data must never appear in search |

### In Google's tools (owner)

- **Google Search Console:** a Domain property `harucookies.com`, verified by a
  `google-site-verification=…` TXT record in Cloudflare DNS (**don't delete it**, or the
  verification is lost), with the sitemap `https://harucookies.com/sitemap.xml` submitted (a
  Domain property needs the full address). Set up on the move (§6).
- **Google Business Profile:** "HARU Cookies", category Bakery, a service-area business (no
  address shown), website `https://harucookies.com` (§6). The verification video was submitted
  on 2026-10-19 and is waiting for Google's review.

Both are in the owner's Google account. To hand them to someone else or to a business account
later, add that account as an owner in each tool, then remove the old one.

## 2. Checking progress

- **Is the site on Google?** Search `site:harucookies.com`. Expected within a few days to a few
  weeks of the move (§6).
- **Search Console:** *URL inspection* (paste `https://harucookies.com/`) should change
  from "URL is unknown to Google" to "URL is on Google". *Sitemaps* should show **Success**.
  *Performance* shows searches and clicks once there's traffic.
- **Business data:** paste the address into https://search.google.com/test/rich-results. It
  should find a valid `Bakery`.
- **Share preview:** send the link in a WhatsApp chat to yourself. Apps cache previews, so a
  change can take days to show.

## 3. When the site changes

- **New or changed page text:** update `<lastmod>` in `apps/web/public/sitemap.xml` to the date of the
  change.
- **New page:** a folder in `apps/web/src/app/` with a `page.tsx` whose `metadata` sets its own title,
  description and `alternates.canonical`; add it to `apps/web/public/sitemap.xml`, and then use *URL inspection → Request indexing* in Search Console.
- **New or renamed flavour:** change the card in `apps/web/src/app/page.tsx` and the matching `MenuItem`
  in the business data on the same page.
- **New photos:** keep the same file names in `apps/web/public/images/`. Keep WebP, about 1000 px wide at
  most, with alt text that describes the photo. If the share photo should change, regenerate
  `apps/web/public/images/og.jpg` (1200×630).
- **Every change goes live** by pushing to `master` (`docs/DEPLOYMENT.md`, "Updating HARU
  later").

## 4. Search targets (set 2026-11-05)

The owner's goals, with what is realistic. Code can make the site eligible; rankings come from
Google Business Profile, reviews, links and time, and differ by searcher location.

| Search | Goal | Realistic? |
|---|---|---|
| Haru Cookies | 1 | Yes, already there |
| Haru | top 3 | Hard: "Haru" is shared by many brands and restaurants worldwide. Most likely in Sri Lanka once the Business Profile, Instagram and Facebook all link here |
| Cookies Sri Lanka, Cookies Colombo | 1 | Possible in months, mainly in the map pack, through the verified Business Profile and reviews. Competes with established bakeries and delivery apps |
| Cookies, Home baked cookies | top 3–5 | Unlikely: "cookies" mostly returns web-browser cookies; "home baked cookies" mostly recipes |
| Chocolate chip cookies | top 3–5 | Very unlikely: recipe sites dominate worldwide |

## 5. Next steps

1. **After the Business Profile is verified:** add the logo, a short description, opening hours
  and real photos. Business Profile photos must show the real business, not AI images. Then add
  the profile's link (and Instagram or Facebook, if created) to the business data as `sameAs`.
2. **Reviews:** ask early customers for a Google review and reply to every one. Reviews weigh
  heavily in local results.
3. **Links to the site:** put `harucookies.com` in every social profile bio, on packaging
  and on order messages.
4. **Real photos on the website:** replace the AI images once real cookies and boxes are
  photographed. Real photos build more trust.
5. **More pages (needs approval as new scope):** a page per flavour, prices and how to order,
  and seasonal gift pages (Avurudu, Christmas, Valentine's). Each page is another way to be
  found.
6. **Email on the domain (optional):** for example `hello@harucookies.com`, through
  Cloudflare Email Routing or a mail provider. This is a DNS change only: keep the Search Console
  TXT record.

## 6. Moving to harucookies.com (2026-10-20, ARCH D-51, D-52)

The site moved to `harucookies.com` so that the address matches the brand. It starts fresh on
Google: the earlier domain is managed separately (ARCH D-52) and doesn't redirect here. Server
steps: `docs/DEPLOYMENT.md`, "Moving to harucookies.com". Owner's
steps in Google's tools, once `https://harucookies.com` loads:

1. **Search Console → Add property → Domain** `harucookies.com`. Google shows a
   `google-site-verification=…` TXT value: add it in Cloudflare → `harucookies.com` → DNS as a
   TXT record on `@`, then click **Verify**.
2. In the new property: **Sitemaps** → submit `https://harucookies.com/sitemap.xml`, then
   **URL inspection** → `https://harucookies.com/` → **Test live URL** → **Request indexing**.
3. Remove the earlier domain's property (**Settings → Remove property**). Don't use *Change of
   address*.
4. **Google Business Profile → Edit profile → Contact → Website:** `https://harucookies.com`.
5. **Rich Results Test** (https://search.google.com/test/rich-results) on
   `https://harucookies.com/`: a valid `Bakery` with the logo.
6. Use `harucookies.com` everywhere the address is given out (social bios, WhatsApp Business,
   packaging).
