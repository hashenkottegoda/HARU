import "./load-env";
import type { NextConfig } from "next";

// Security headers (ARCHITECTURE §9, D-48). The script policy allows only this origin; inline
// scripts stay allowed because the static shell (cacheComponents, D-15) carries Next's inline
// bootstrap scripts and a per-request nonce can't reach a prerendered shell. The app renders no
// user-supplied HTML, and every other directive (no plugins, no foreign connections, forms and
// <base> pinned to this origin, no framing) is strict. Dev needs eval for React's error overlay.
const isDev = process.env.NODE_ENV === "development";

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "manifest-src 'self'",
  "worker-src 'self' blob:",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  // The shared workspace packages ship TypeScript source; Next compiles them with the app.
  transpilePackages: ["@haru/db", "@haru/domain"],
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  experimental: {
    // Cookie type images may be up to 2 MB (D-43), plus the multipart form's own overhead.
    serverActions: { bodySizeLimit: "2200kb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
