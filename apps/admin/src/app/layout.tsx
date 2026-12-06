import type { Metadata, Viewport } from "next";
import { Fredoka, Nunito } from "next/font/google";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BRAND_BACKGROUND } from "@/lib/brand";
import "./globals.css";

const fredoka = Fredoka({
  variable: "--font-fredoka",
  subsets: ["latin"],
  weight: ["500", "600"],
});

const nunito = Nunito({
  variable: "--font-nunito",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "HARU Admin", template: "%s · HARU Admin" },
  description: "Private admin for HARU Cookies.",
  applicationName: "HARU Admin",
  // Private app: keep every page out of search engines (ARCHITECTURE §9).
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: BRAND_BACKGROUND,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-LK" className={`${fredoka.variable} ${nunito.variable}`}>
      <body className="min-h-dvh">
        <TooltipProvider>{children}</TooltipProvider>
      </body>
    </html>
  );
}
