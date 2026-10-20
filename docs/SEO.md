# HARU Cookies: SEO

How the public site at **https://harucookies.com** is set up to be found on Google, what
the owner set up in Google's tools, how to check progress, and what to do next. Hosting and
deployment: `docs/DEPLOYMENT.md`. Why the site exists and how it's kept apart from the admin:
ARCH D-50.

## 1. What's in place

### On the website (`site/`)

| What | Where | Why |
|---|---|---|
| Page title: "HARU Cookies \| Home-baked cookies in Sri Lanka" | `site/index.html` `<title>` | The blue headline in Google results and the browser tab |
| Description: "Freshly baked cookies, irresistible flavours, and something sweet worth sharing." | `<meta name="description">` | The grey text under the headline (Google may rewrite it per search) |
| Share preview: same title and description, plus a 1200×630 image | `og:*` and `twitter:card` tags, `site/images/og.jpg` | What WhatsApp, Facebook and others show when the link is shared |
| Business data: `Bakery` with name, logo, images, Sri Lanka, LKR and the three flavours | `<script type="application/ld+json">` | Lets Google understand the business and its products |
| One address: `www`, `http` and the old `haruinternational.com` redirect to `https://harucookies.com/`, plus a canonical tag | `deploy/haru.caddy`, `<link rel="canonical">` | Google counts one site, not several |
| `robots.txt` (everything allowed) and `sitemap.xml` (the home page) | `site/robots.txt`, `site/sitemap.xml` | Tells Google it may index the site and where the pages are |
| Fast, mobile-friendly page | WebP images of 60–170 KB with sizes set, lazy-loaded below the fold, no scripts | Speed and mobile use are ranking factors |
| Alt text on every image, one `h1`, sections with `h2`/`h3` | `site/index.html` | Accessibility, and Google reads it as content |
| A real 404 page marked `noindex` | `site/404.html` | Broken links land somewhere useful and aren't indexed |
| Admin hidden from Google | The app's `noindex` plus `X-Robots-Tag: noindex, nofollow` on `admin.harucookies.com` | Business data must never appear in search |

### In Google's tools (owner, 2026-10-19)

- **Google Search Console:** a Domain property `haruinternational.com`, verified by a
  `google-site-verification=…` TXT record in Cloudflare DNS (**don't delete it**, or the
  verification is lost). The sitemap `https://haruinternational.com/sitemap.xml` was submitted
  (a Domain property needs the full address), the live URL test passed and indexing was requested.
  On the move to `harucookies.com` it gets a second Domain property, set up the same way (§5).
- **Google Business Profile:** "HARU Cookies", category Bakery, a service-area business (no
  address shown), website `https://haruinternational.com` (change it to
  `https://harucookies.com`, §5). The verification video was submitted on 2026-10-19 and is
  waiting for Google's review.

Both are in the owner's Google account. To hand them to someone else or to a business account
later, add that account as an owner in each tool, then remove the old one.

## 2. Checking progress

- **Is the site on Google?** Search `site:harucookies.com`. Expected within a few days to a few
  weeks of the move (§5); until then Google may still show `haruinternational.com`.
- **Search Console:** *URL inspection* (paste `https://harucookies.com/`) should change
  from "URL is unknown to Google" to "URL is on Google". *Sitemaps* should show **Success**.
  *Performance* shows searches and clicks once there's traffic.
- **Business data:** paste the address into https://search.google.com/test/rich-results. It
  should find a valid `Bakery`.
- **Share preview:** send the link in a WhatsApp chat to yourself. Apps cache previews, so a
  change can take days to show.

## 3. When the site changes

- **New or changed page text:** update `<lastmod>` in `site/sitemap.xml` to the date of the
  change.
- **New page:** give it its own `<title>`, description and canonical tag, add it to
  `site/sitemap.xml`, and then use *URL inspection → Request indexing* in Search Console.
- **New or renamed flavour:** change the card in `site/index.html` and the matching `MenuItem`
  in the business data on the same page.
- **New photos:** keep the same file names in `site/images/`. Keep WebP, about 1000 px wide at
  most, with alt text that describes the photo. If the hero photo changes, regenerate
  `site/images/og.jpg` (1200×630).
- **Every change goes live** by pushing to `master` (`docs/DEPLOYMENT.md`, "Updating HARU
  later").

## 4. Next steps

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

## 5. Moving to harucookies.com (2026-10-20, ARCH D-51)

The site moved from `haruinternational.com` so that the address matches the brand. Every old
address answers with a 301 redirect to the same path on `harucookies.com` (`deploy/haru.caddy`),
which passes Google's existing entry and any links to the new domain. Server steps:
`docs/DEPLOYMENT.md`, "Moving to harucookies.com". Owner's steps in Google's tools, once
`https://harucookies.com` loads and the old address redirects:

1. **Search Console → Add property → Domain** `harucookies.com`. Google shows a
   `google-site-verification=…` TXT value: add it in Cloudflare → `harucookies.com` → DNS as a
   TXT record on `@`, then click **Verify**. Keep the old property and its TXT record.
2. In the new property: **Sitemaps** → submit `https://harucookies.com/sitemap.xml`, then
   **URL inspection** → `https://harucookies.com/` → **Test live URL** → **Request indexing**.
3. In the **old** property (`haruinternational.com`): **Settings → Change of address** → pick
   `harucookies.com` → **Validate & update**. Google checks the redirect and moves the site over
   about 180 days.
4. **Google Business Profile → Edit profile → Contact → Website:** `https://harucookies.com`.
5. **Rich Results Test** (https://search.google.com/test/rich-results) on
   `https://harucookies.com/`: a valid `Bakery` with the logo.
6. Change the address anywhere else it was given out (social bios, WhatsApp Business).

Keep `haruinternational.com` registered, with its DNS records and redirects, for at least a
year, so old links and search results keep working.
