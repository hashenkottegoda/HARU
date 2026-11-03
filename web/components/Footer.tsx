"use client";

import { usePathname } from "next/navigation";

// The original site's footer: the disc logo half over the top edge of a dark band. The thank-you
// line follows the page (prerendered per page, so it's in the HTML without JavaScript).
export function Footer() {
  const path = usePathname();
  // Exact match: the 404 page (prerendered with the default line) may be served under /connect/….
  const [lead, accent] =
    path === "/connect" || path === "/connect/"
      ? ["Thank you for being part of", "our story."]
      : ["Something sweet is", "almost ready."];
  return (
    <footer className="foot">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="foot-logo"
        src="/brand/logo-circle.webp"
        width={224}
        height={224}
        alt="HARU Cookies"
        loading="lazy"
      />
      <p className="foot-line">
        {lead} <em>{accent}</em>
      </p>
      <small>© 2026 HARU Cookies · Home-baked in Sri Lanka</small>
    </footer>
  );
}
