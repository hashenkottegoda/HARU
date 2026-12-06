import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icons";
import { SHARED_OPEN_GRAPH } from "@/lib/seo";

// The home page: the original coming-soon page (ARCH D-50) in the /connect/ theme, with the HARU
// reel in place of the arched photo (D-59). Still no ordering, prices or forms.
const DESCRIPTION =
  "Freshly baked cookies, irresistible flavours, and something sweet worth sharing.";
// What Google shows under the title: the searches HARU wants to be found for (docs/SEO.md).
const TITLE = "Haru Cookies | Premium Cookies in Colombo, Sri Lanka";
const META_DESCRIPTION =
  "Premium home-baked cookies in Colombo, Sri Lanka: classic chocolate chip, Choco Overload and Coffee Crunch, baked in small batches and packed in gift boxes and tins.";

export const metadata: Metadata = {
  title: TITLE,
  description: META_DESCRIPTION,
  alternates: { canonical: "/" },
  robots: { index: true, follow: true, "max-image-preview": "large" },
  openGraph: {
    ...SHARED_OPEN_GRAPH,
    title: TITLE,
    description: META_DESCRIPTION,
    url: "/",
  },
};

const FLAVOURS = [
  {
    img: "/images/2-chocochip.webp",
    alt: "A stack of golden chocolate chip cookies, the top one broken to show a soft centre",
    tag: "No. 01 · The classic",
    name: "Classic Choco Chip",
    text: "Our chocolate chip cookie: golden edges, a soft middle and plenty of chocolate.",
  },
  {
    img: "/images/3-flavour2.webp",
    alt: "A double chocolate cookie loaded with chocolate chunks",
    tag: "No. 02 · For chocolate lovers",
    name: "Choco Overload",
    text: "Rich chocolate dough, packed with chocolate chunks.",
  },
  {
    img: "/images/4-flavour3.webp",
    alt: "A Coffee Crunch cookie peeking out from under a pink cloth",
    tag: "No. 03 · For coffee lovers",
    name: "Coffee Crunch",
    text: "A coffee-kissed cookie with a crunchy, golden bite.",
  },
];

const GIFTS = [
  {
    img: "/images/5-giftbox.webp",
    alt: "A pink cookie gift box with a hot pink satin bow and cookies beside it",
    name: "The HARU gift box",
    text: "Blush-pink box, satin ribbon and a handwritten note.",
  },
  {
    img: "/images/6-tin.webp",
    alt: "An open pink cookie tin filled with chocolate chip cookies",
    name: "Cookie tins",
    text: "A keepsake tin, filled to the brim for bigger celebrations.",
  },
];

const PROMISES = [
  {
    icon: "i-batch",
    name: "Small batches",
    text: "Baked fresh at home, never from a factory line.",
  },
  {
    icon: "i-leaf",
    name: "Real ingredients",
    text: "Butter, good chocolate and nothing we can't pronounce.",
  },
  { icon: "i-gift", name: "Gift-ready", text: "Boxed, ribboned and ready to hand over." },
];

const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "Bakery",
  "@id": "https://harucookies.com/#bakery",
  name: "HARU Cookies",
  alternateName: ["Haru Cookies", "HARU", "Haru"],
  url: "https://harucookies.com/",
  logo: "https://harucookies.com/brand/logo.webp",
  image: [
    "https://harucookies.com/images/og.jpg",
    "https://harucookies.com/images/2-chocochip.webp",
  ],
  description:
    "Premium soft, chewy, small-batch cookies, home-baked in Colombo, Sri Lanka, and packed in gift boxes and tins.",
  servesCuisine: "Cookies",
  currenciesAccepted: "LKR",
  address: { "@type": "PostalAddress", addressLocality: "Colombo", addressCountry: "LK" },
  areaServed: [
    { "@type": "City", name: "Colombo" },
    { "@type": "Country", name: "Sri Lanka" },
  ],
  sameAs: ["https://www.instagram.com/harucookies.co/", "https://www.facebook.com/harucookies.co"],
  hasMenu: {
    "@type": "Menu",
    name: "HARU Cookies flavours",
    hasMenuSection: {
      "@type": "MenuSection",
      name: "Cookies",
      hasMenuItem: FLAVOURS.map((f) => ({
        "@type": "MenuItem",
        name: f.name,
        description: f.text,
      })),
    },
  },
};

/* eslint-disable @next/next/no-img-element -- a static export serves the files as they are */
export default function HomePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
      />
      <div className="content home">
        <div className="content-inner hero-copy">
          <header className="greeting">
            <h1>
              Something sweet is <em>almost ready.</em>
            </h1>
            <p className="lede">{DESCRIPTION}</p>
          </header>
          <p className="soon">
            <span className="dot" aria-hidden="true"></span>Opening soon in Colombo, Sri Lanka
          </p>
          <nav className="actions" aria-label="On this page">
            <a className="btn btn-primary" href="#flavours">
              Meet the flavours
            </a>
            <a className="btn btn-ghost" href="#gifts">
              See the gift boxes
            </a>
          </nav>
        </div>
      </div>

      <div className="below">
        <section className="section" id="flavours" aria-labelledby="flavours-title">
          <div className="wrap">
            <div className="section-head">
              <p className="eyebrow">On the cooling rack</p>
              <h2 id="flavours-title">The first three flavours</h2>
              <p>A classic, one for chocolate lovers and one for coffee lovers.</p>
            </div>
            <div className="flavours">
              {FLAVOURS.map((f) => (
                <article className="flavour" key={f.name}>
                  <figure className="photo">
                    <img src={f.img} width={960} height={720} alt={f.alt} loading="lazy" />
                  </figure>
                  <div className="flavour-body">
                    <p className="tag">{f.tag}</p>
                    <h3>{f.name}</h3>
                    <p>{f.text}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="section gifting" id="gifts" aria-labelledby="gifts-title">
          <div className="wrap">
            <div className="section-head">
              <p className="eyebrow">Wrapped with love</p>
              <h2 id="gifts-title">Boxes made for gifting</h2>
              <p>
                Every order is packed by hand, ready for birthdays, thank-yous and &quot;just
                because&quot; days.
              </p>
            </div>
            <div className="gifts">
              {GIFTS.map((g) => (
                <article className="gift" key={g.name}>
                  <figure className="photo">
                    <img src={g.img} width={800} height={1000} alt={g.alt} loading="lazy" />
                  </figure>
                  <div className="gift-body">
                    <h3>{g.name}</h3>
                    <p>{g.text}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="section promise" aria-labelledby="promise-title">
          <div className="wrap">
            <h2 id="promise-title" className="visually-hidden">
              Our promise
            </h2>
            <ul className="promises">
              {PROMISES.map((p) => (
                <li key={p.name}>
                  <span className="ico" aria-hidden="true">
                    <Icon id={p.icon} />
                  </span>
                  <h3>{p.name}</h3>
                  <p>{p.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="closing" aria-labelledby="closing-title">
          <div className="wrap">
            <span className="closing-heart" aria-hidden="true">
              <Icon id="i-heart" viewBox="0 0 24 22" />
            </span>
            <h2 id="closing-title">The oven is warming up.</h2>
            <p>We&apos;re putting the finishing touches on the first batch. See you very soon.</p>
            <Link className="btn btn-ghost" href="/connect/">
              Contact Us
            </Link>
          </div>
        </section>
      </div>
    </>
  );
}
