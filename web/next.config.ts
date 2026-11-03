import type { NextConfig } from "next";

// The public site (harucookies.com, ARCH D-59): a static export served by nginx. Every page is
// prerendered HTML; after the first load, links between pages are client-side, so the shared
// layout (header and the HARU reel) stays mounted and the video keeps playing. Security headers
// are set by Caddy (deploy/haru.caddy), since a static export has no server to send them.
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  poweredByHeader: false,
  // Its own project: never the admin app in the folder above.
  turbopack: { root: import.meta.dirname },
  outputFileTracingRoot: import.meta.dirname,
};

export default nextConfig;
