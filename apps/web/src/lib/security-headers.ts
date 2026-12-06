// Security headers for every response of the public site (docs/STRUCTURE_AND_STACK.md,
// "Security"). They live in the app, next to the code that needs them, so a change ships and is
// tested with that code. Caddy adds HSTS only, because only it knows the site is served on HTTPS.
//
// When a payment gateway arrives, add its hosts here and only here: e.g. its checkout page to
// form-action (a redirect-to-gateway form) and nothing else. Never add '*' or 'unsafe-eval'.

/** The Content-Security-Policy, one directive per key. */
export function cspDirectives(isDev: boolean): Record<string, string[]> {
  return {
    "default-src": ["'none'"],
    // Next's prerendered pages carry inline bootstrap scripts; dev also needs eval for the overlay.
    "script-src": ["'self'", "'unsafe-inline'", ...(isDev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'"],
    "media-src": ["'self'"],
    "font-src": ["'self'"],
    "connect-src": ["'self'"],
    "manifest-src": ["'self'"],
    // Forms may post to this site only (order forms, Server Actions).
    "form-action": ["'self'"],
    "base-uri": ["'none'"],
    "frame-ancestors": ["'none'"],
  };
}

export function contentSecurityPolicy(isDev: boolean): string {
  return Object.entries(cspDirectives(isDev))
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

export function securityHeaders(isDev: boolean): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(isDev) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
    },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
}
