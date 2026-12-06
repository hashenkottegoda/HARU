import type { Metadata, Viewport } from "next";
import { Fredoka, Nunito } from "next/font/google";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { Sprite } from "@/components/Icons";
import { Reel } from "@/components/Reel";
import { THEME_COLOR } from "@/lib/brand";
import { SHARED_OPEN_GRAPH } from "@/lib/seo";
import "./globals.css";

// Self-hosted at build time, so the site needs no font CDN (ARCH D-59).
const fredoka = Fredoka({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-fredoka",
  display: "swap",
});
const nunito = Nunito({
  subsets: ["latin"],
  weight: ["400", "600", "800"],
  variable: "--font-nunito",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://harucookies.com"),
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
    ],
    apple: "/apple-touch-icon.png",
  },
  openGraph: SHARED_OPEN_GRAPH,
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: THEME_COLOR,
};

// One layout for every page: the header, the reel and the footer stay mounted across
// navigation; only the page beside (and below) the reel changes.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${fredoka.variable} ${nunito.variable}`}>
      <body>
        <Sprite />
        <a className="skip" href="#main">
          Skip to content
        </a>
        <Header />
        <main id="main" className="page">
          <Reel />
          {children}
        </main>
        <Footer />
      </body>
    </html>
  );
}
