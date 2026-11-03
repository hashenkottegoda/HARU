import type { Metadata } from "next";

// Open Graph fields every page shares. A page's own `openGraph` replaces the layout's whole
// object (Next merges metadata one level deep), so pages spread this in rather than relying on
// the layout.
export const SHARED_OPEN_GRAPH = {
  type: "website",
  siteName: "HARU Cookies",
  locale: "en_LK",
  images: [
    {
      url: "/images/og.jpg",
      width: 1200,
      height: 630,
      alt: "Chocolate chip cookies spilling out of a pink HARU gift box",
    },
  ],
} satisfies NonNullable<Metadata["openGraph"]>;
