import "./load-env";
import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security-headers";

// The public site (harucookies.com): a Next.js server app, built and run like the admin
// (docs/STRUCTURE_AND_STACK.md). Pages without data are still prerendered at build time; pages
// that read the database render on request. Links between pages are client-side, so the shared
// layout (header and the HARU reel) stays mounted and the video keeps playing.
const isDev = process.env.NODE_ENV === "development";

// Photos, the reel and logos change rarely: browsers may keep them for a week.
const longLived = [{ key: "Cache-Control", value: "public, max-age=604800" }];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Folder URLs (/connect/): the printed QR code points at /connect/.
  trailingSlash: true,
  // Images are already sized and compressed as WebP (pnpm icons); no runtime resizing needed.
  images: { unoptimized: true },
  // The shared workspace packages ship TypeScript source; Next compiles them with the app.
  transpilePackages: ["@haru/db", "@haru/domain"],
  turbopack: {
    rules: {
      // Only the site's own stylesheet: next/font's generated CSS must not go through Tailwind.
      "globals.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders(isDev) },
      { source: "/images/:path*", headers: longLived },
      { source: "/video/:path*", headers: longLived },
      { source: "/brand/:path*", headers: longLived },
    ];
  },
};

export default nextConfig;
