import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icons";
import { SHARED_OPEN_GRAPH } from "@/lib/seo";

// /connect/: the thank-you card's QR code (ARCH D-58). The one page with contact links (an
// exception to D-50); the contacts match deploy/gmail-auto-reply.gs.
export const metadata: Metadata = {
  title: "Thank you | HARU Cookies",
  description:
    "Thank you for choosing HARU Cookies. Follow us on Instagram and Facebook, chat with us on WhatsApp, or visit our website.",
  alternates: { canonical: "/connect/" },
  openGraph: {
    ...SHARED_OPEN_GRAPH,
    title: "Thank you | HARU Cookies",
    description:
      "Thank you for choosing HARU Cookies. Come say hello on Instagram, Facebook and WhatsApp.",
    url: "/connect/",
  },
};

type Row = { href: string; icon: string; title: string; detail: string; lead?: boolean };
const ROWS: Row[] = [
  {
    href: "https://www.instagram.com/harucookies.co/",
    icon: "i-instagram",
    title: "Follow us on Instagram",
    detail: "@harucookies.co",
    lead: true,
  },
  {
    href: "https://www.facebook.com/harucookies.co",
    icon: "i-facebook",
    title: "Like us on Facebook",
    detail: "@harucookies.co",
  },
  {
    href: "https://wa.me/94774488163",
    icon: "i-chat",
    title: "Chat on WhatsApp",
    detail: "077 448 8163",
  },
  { href: "/", icon: "i-globe", title: "Visit our website", detail: "harucookies.com" },
];

function RowBody({ icon, title, detail }: Row) {
  return (
    <>
      <span className="link-ico">
        <Icon id={icon} />
      </span>
      <span className="link-text">
        <strong>{title}</strong>
        <span>{detail}</span>
      </span>
      <Icon id="i-arrow" className="link-arrow" />
    </>
  );
}

export default function ConnectPage() {
  return (
    <div className="content connect">
      <div className="content-inner">
        <header className="greeting">
          <h1>
            Hello there, <em>sweet friend!</em>
          </h1>
          <p className="lede">
            <span className="lede-line">Thank you for visiting HARU Cookies.</span> We hope every
            bite made your day a little sweeter.
          </p>
        </header>

        <section className="links-block" aria-labelledby="links-title">
          <h2 id="links-title" className="eyebrow">
            Let&apos;s stay in touch
          </h2>
          <ul className="links">
            {ROWS.map((row) => (
              <li key={row.href}>
                {/* The website row stays in the app, so the reel keeps playing. */}
                {row.href.startsWith("/") ? (
                  <Link className="link" href={row.href}>
                    <RowBody {...row} />
                  </Link>
                ) : (
                  <a className={row.lead ? "link link-lead" : "link"} href={row.href}>
                    <RowBody {...row} />
                  </a>
                )}
              </li>
            ))}
          </ul>

          <ul className="quick" aria-label="Call or email">
            <li>
              <a className="quick-link" href="tel:+94774488163">
                <Icon id="i-phone" />
                <span>Call us</span>
              </a>
            </li>
            <li>
              <a className="quick-link" href="mailto:orders@harucookies.com">
                <Icon id="i-mail" />
                <span>Email us</span>
              </a>
            </li>
          </ul>
        </section>

        <aside className="share" aria-labelledby="share-title">
          <span className="share-heart">
            <Icon id="i-heart" viewBox="0 0 24 22" />
          </span>
          <div>
            <h2 id="share-title">Loved your cookies?</h2>
            <p>
              Share a photo and tag <strong>@harucookies.co</strong>. Seeing your cookie moments
              makes our day.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
