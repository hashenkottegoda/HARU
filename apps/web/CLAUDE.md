# HARU public site (`apps/web`): Instructions

The public site at https://harucookies.com, where customers will browse cookies, order and pay. It runs as a Next.js server (`next start`) in its own container and reads the same database as the admin. The repo-wide rules are in the root `CLAUDE.md`; this file adds the public site's own.

**Read first:** `docs/STRUCTURE_AND_STACK.md`: the stack and why (§4), how a feature is built (§5), the sample feature (§6), money and the database (§7), payments (§8), customers and abuse protection (§9), security (§10), testing (§11), planning (§12).

**Code quality is required, not optional:** follow SOLID, clean code with no duplication, and secure-coding practices exactly as written in `docs/STRUCTURE_AND_STACK.md` §5.1 and §10, in every change.

**Requirements and plan:** written by the person building this app, with the owner, in `docs/web/` (`REQUIREMENTS.md`, `PLAN.md`, `DECISIONS.md`). Read them before working and follow the current step. If they don't exist yet, don't invent requirements: ask.

## Layout

```
src/app/            pages and route handlers: / (home), /connect/ (QR code page), /cookies/ (sample)
src/features/       one folder per feature, layered like the admin (cookies is the sample)
src/components/     Header, Footer, Reel (the video), Icons (SVG sprite)
src/lib/            db.ts (getDb), env.ts, security-headers.ts, seo.ts, brand.ts, repo-root.ts
public/             images, video, logos (served as files; regenerate logos with `pnpm icons`)
tests/unit/         source and header checks;  tests/e2e/  Playwright (4 widths + axe)
```

## Rules

- **Layers:** `*.calc.ts` (pure, unit tested) · `schemas.ts` (Zod) · `queries.ts`/`service.ts` (`import "server-only"`, the only database users, via `getDb()` from `src/lib/db.ts`) · `actions.ts` (Zod `safeParse(unknown)` → service → `ActionResult` from `@haru/domain`) · `components/` (UI only). Pages stay thin. Copy the pattern of `src/features/cookies/`.
- **Pages that read the database** render on request: `await connection()` (from `next/server`) inside a `<Suspense>` boundary, because the build has no database. Static pages stay prerendered.
- **Prices and totals** are calculated on the server from the database, with `Decimal` (`@haru/domain/decimal`) and shown with `formatLKR`. Never trust a price, total or discount from the browser.
- **Payments:** an order is paid only when a verified server-to-server notification from the gateway arrives (signature, amount, currency checked), handled exactly once (unique payment key + conditional status update). The browser's return redirect proves nothing. Secrets only in `.env`.
- **Never expose admin-only data.** Select only the columns a page needs. Never import from `apps/admin`.
- **Security headers** live in `src/lib/security-headers.ts` (tested in `tests/unit/site-sources.test.ts`). Add a gateway's host there only when needed, never `*`. Caddy adds HSTS only.
- **Public writes** (order forms) need Zod validation on the server, bot protection (Turnstile is recommended) and rate limits. Customer accounts, if added, use a separate Better Auth setup and tables, never the admin's.
- **Brand:** reuse the site's header, footer, reel and classes. Colours only from the tokens in `src/app/globals.css` (`:root` and the Tailwind `@theme`: `bg-cream`, `text-choc`, `bg-pink`…); `src/lib/brand.ts` holds the one colour metadata needs. Tailwind is loaded without its preflight reset, so existing pages look as designed. Fonts: Fredoka (headings), Nunito (body).
- **URLs** end with a slash (`trailingSlash: true`); the printed QR code points at `/connect/`. When a page is added, give it its own `metadata` (title, description, canonical) and add it to `public/sitemap.xml` (`docs/SEO.md`).
- **Pushing to `master` deploys this site live.** Run `pnpm verify` (and `pnpm test:e2e:web` when pages changed) first. Don't link unfinished pages from live ones.

## Commands

```
pnpm web:dev         # http://127.0.0.1:4321 (from the repo root)
pnpm web:build       # production build;  pnpm web:start serves it on 4321
pnpm --filter @haru/web test       # unit tests + coverage (≥ 95 % on *.calc.ts and security-headers.ts)
pnpm test:e2e:web    # Playwright, 4 widths + axe, against a production build and haru_test
```
