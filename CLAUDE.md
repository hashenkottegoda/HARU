# HARU Admin: Project Instructions

Private admin web app for HARU Cookies, a home cookie business in Sri Lanka. It covers ingredient inventory, recipes, scaled recipe calculations, baking sessions and production costing.

## Source of truth

1. `HARU_Admin_System_Plan.md`: business requirements. **Never contradict it.** If a task seems to need a change to it, stop and ask.
2. `docs/ARCHITECTURE.md`: module boundaries, data model, exact formulas (§4), UI tokens (§7), testing (§8), security (§9), decision log (§10).
3. `docs/IMPLEMENTATION_PLAN.md`: ordered milestones. Work on **one milestone at a time** and meet its acceptance criteria before starting the next.

If the documents disagree, the plan wins. Flag the conflict instead of guessing.

**Current milestone:** M0–M12 are done and verified (2026-10-18 to 2026-10-19; checkpoints C1, C2, C3 and the security review passed). v1 is live at https://admin.harucookies.com on the owner's OVH VPS, next to the lecture app; https://harucookies.com serves the public site from `web/` (a Next.js static export served by nginx, ARCH D-50 to D-52, D-58, D-59; SEO in `docs/SEO.md`). Mail to orders@harucookies.com gets an automatic reply from a Google Apps Script in the owner's Gmail (`deploy/gmail-auto-reply.gs`, ARCH D-53, live since 2026-10-20); it is not deployed with the app, so after editing it, paste it into Apps Script by hand (`docs/DEPLOYMENT.md`). `README.md` is the short overview for people new to the repo. Updates deploy automatically on every push to `master` (`.github/workflows/deploy.yml`: `pnpm verify`, then deploy over SSH); by hand: `cd ~/HARU && git pull --ff-only && bash scripts/deploy.sh` on the server (`docs/DEPLOYMENT.md`). Next: M13 production hardening is **proposed and needs the owner's approval** before it starts (`docs/IMPLEMENTATION_PLAN.md`, `docs/OPERATIONS.md` §8).

## Stack

Exact pinned versions and the reasons for them: ARCH §10 (D-15 to D-21) and §11. Next 16.4 ships its docs in `node_modules/next/dist/docs/`. Read them before using a Next API.

Next.js (App Router) · TypeScript `strict` · PostgreSQL · Prisma · Better Auth · Tailwind CSS v4 · shadcn/ui · Zod · React Hook Form · decimal.js (via Prisma `Decimal`) · Vitest · Playwright + @axe-core/playwright · pnpm · Docker Compose for local Postgres.

## Commands

First run: `cp .env.example .env`, set `BETTER_AUTH_SECRET` in `.env` (`openssl rand -base64 32`), then `pnpm install && pnpm site:install && pnpm db:up && pnpm db:migrate && pnpm db:seed && pnpm admin:create`. Keep this list accurate.

```
pnpm dev               # start dev server
pnpm db:up             # start local Postgres (docker compose; creates haru + haru_test)
pnpm db:migrate        # prisma migrate dev
pnpm db:generate       # regenerate the Prisma client
pnpm db:seed           # seed sample data (dev only)
pnpm admin:create      # create an admin (interactive, password not echoed); add --reset to reset one
pnpm health            # env + DB + pending-migration check; `pnpm health http://localhost:3000` also checks a running app
pnpm backup            # pg_dump + cookie images into backups/haru-<time>/ (docs/OPERATIONS.md)
pnpm restore <folder>  # restore a backup (asks for the database name; RESTORE_DATABASE_URL to target another DB)
bash scripts/smoke.sh https://<site> [ip]  # outside check of a deployed site (server setup and updates: docs/DEPLOYMENT.md)
pnpm icons             # regenerate icons and logo sizes from the four sources in public/brand/ (ARCH §7.1)
pnpm format            # prettier --write (format:check is part of verify)
pnpm lint              # eslint
pnpm typecheck         # next typegen + tsc --noEmit
pnpm test              # vitest unit tests (pure logic) + coverage thresholds on lib/** and *.calc.ts
pnpm test:integration  # vitest against the haru_test Postgres database
pnpm test:e2e          # playwright (4 viewports + axe + overflow checks, 2 workers), against haru_test
pnpm site:install      # install the public site's own dependencies (web/, outside the root workspace)
pnpm site:dev          # public site dev server on 127.0.0.1:4321
pnpm site:build        # public site static export to web/out
pnpm site:serve        # serve web/out on 127.0.0.1:4321, as nginx would
pnpm test:site         # playwright against the built public site (tests/e2e-site/)
pnpm verify            # format:check + lint + typecheck + test + test:integration + build + site:build. Run before saying a milestone is done
```

## Non-negotiable business rules

Exact formulas are in `docs/ARCHITECTURE.md §4`. Summary:

- Currency is **LKR**, shown as `Rs. 1,234.50`. Money, quantities and factors are **never JavaScript `number`** in calculations. Use `Decimal`. Money is stored as `Decimal(14,4)`, unit costs/WAC as `Decimal(18,8)`. Round only when persisting (column scale) and for display (2 dp, half-up).
- Ingredient base units are `g`, `ml` and `piece`. All stock and recipe quantities are stored in the base unit. Each ingredient has `grams_per_unit` (g = 1, ml default 1, piece required, e.g. egg 50) used for dough weight.
- Ingredients have **saved purchase options** (pack sizes in the base unit, each with a latest known price). Every purchase keeps its own pack size and price paid. A price change must be confirmed before the option's latest price is updated.
- Stock is valued by **weighted-average cost** (WAC). Purchases and incoming adjustments change WAC. Consumption, waste and outgoing adjustments use the current WAC and do not change it. Stock never goes negative.
- Every stock change writes a row to the append-only `stock_movements` ledger in the same DB transaction, through `features/inventory/service.ts` only. Never update `ingredients.stock_qty` any other way.
- Cookie types (`recipes`) have **versioned recipes**. Every recipe save creates a new immutable version. Versions are never updated or deleted, only archived.
- Estimated dough weight = Σ qty × grams_per_unit. The base dough weight is the measured weight if recorded, otherwise the estimate.
- Scaling: `scaled_qty = qty × (cookies × weight per cookie) / base dough weight` (multiply before dividing).
- Countable (`piece`) ingredients **display fractional** scaled quantities (1.4 eggs) but are **costed and deducted at the rounded-up whole count** (2 eggs), per session item. Round to 6 dp before `ceil`.
- Oven rate is **Rs. 150/hour**, stored as a setting and snapshotted on each session. Oven cost = hours × rate, allocated across a session's cookie types **in proportion to raw dough weight** (largest-remainder rounding so the shares add up exactly). A single type takes all of it.
- `cookies_produced = saleable + waste`. Cost per cookie = total production cost ÷ **cookies produced**. Cost per saleable cookie is shown for information only.
- The calculator **never** changes stock. Calculations can be temporary or saved (saved ones keep a snapshot).
- Stock is deducted **only when a baking session is confirmed**, in one transaction, with checks for sufficient stock (all shortages reported) and **idempotent** protection against double confirmation (conditional status update + unique ledger keys). Draft and cancelled sessions consume nothing. Confirmed sessions are corrected only through auditable reversal, never by editing or deleting.
- Ingredient, oven and future cost components (packaging, labels, delivery, fees) are stored as **separate `cost_snapshots` components**, with `ESTIMATED` and `ACTUAL` kinds.
- Out of scope for v1: storefront, ordering, payments, packaging management, and monthly finance. Do not build them. The schema must not block them.

## Architecture rules

- Feature modules live in `src/features/<feature>/`. Layers:
  - `*.calc.ts`: **pure** domain functions. No I/O, no Prisma, no React, no `Date.now()`. Unit tested with golden examples.
  - `schemas.ts`: Zod schemas shared by client forms and the server.
  - `queries.ts` (reads) and `service.ts` (writes and transactions): `import "server-only"`. The only places that touch Prisma (plus `lib/db.ts`, `lib/auth/auth.ts`, `prisma/`, `scripts/`, `tests/`).
  - `actions.ts`: Server Actions. **Always** `requireAdmin()` → Zod `safeParse` → call the service → return `ActionResult`. No business logic.
  - `components/`: UI only. No Prisma and no cost maths beyond formatting. Live previews may call the feature's `*.calc.ts`, but the server always recomputes.
- Cross-feature use goes through the other feature's `service.ts`/`queries.ts`/`*.calc.ts` exports only (ARCH §3.3), never its components or internals.
- Decimals cross to the client as strings. Never pass a `Decimal` object to a client component.
- Prefer Server Components. Use `"use client"` only for interactive pieces such as forms, menus and live previews.
- Don't add abstractions such as generic repositories, base classes, DI containers or event buses unless the same code is duplicated three times.

## Security rules

- Authorization is checked **on the server in every action, route handler and data-loading page** with `requireAdmin()` (`lib/auth/guard.ts`). `proxy.ts` redirects are a convenience, not security. The only public route is `POST /api/auth/sign-in/email`. Never call `requireAdmin()` inside `"use cache"`.
- Validate every input on the server with Zod, even if the client already validated it. Recompute all costs and totals server-side and never trust totals from the client.
- Use Prisma's query API. Tagged-template `$queryRaw` only where needed (row locks, reports). **Never** `$queryRawUnsafe`/`$executeRawUnsafe`.
- Public sign-up is disabled. Admins are created with `pnpm admin:create`.
- Never log passwords, session tokens, cookies or full request bodies. Never commit `.env*` files except `.env.example`.

## UI and brand rules

- The logo is `public/brand/logo.png` (the badge), the cookie mark `public/brand/logo-mark.png` for small places, and the stacked logo `public/brand/logo-full.png` where the name should be read (login, 404, loading splash, public site), plus its cream-disc version for dark surfaces (ARCH §7.1, D-56, D-57: `<BrandLogo variant="full|stacked|mark">`). **Use it wherever it fits:** login screen, sidebar and mobile top bar, favicon and app icons, printable recipe sheets, 404 and empty states, and the loading splash. Always render it through `<BrandLogo>` with `alt="HARU Cookies"` (or `decorative` when the name is printed next to it). Never stretch, crop, recolour or filter it.
- The UI theme comes from the logo palette (cream, chocolate brown, rose pink, biscuit). Use only the colour tokens from ARCH §7.2. Never hard-code hex values in components (lint-enforced).
  - Chocolate and rose, like the logo (ARCH D-56). Primary actions use `primary` (logo chocolate #753418, white text 9.29:1). Rose marks what is selected or clickable: links and the selected nav item use `primary-strong` (#9A2E52), the focus ring uses `ring` (#B03A62). Panels use the oat `muted`/`secondary`; the selected nav item uses the blush `accent`. The raw logo rose #E76B8D (`brand`) fails as a background for white text and as text or a focus ring on cream (2.87:1). Use it only for decoration (hearts, flourishes, chart series).
  - Pink text on pink surfaces uses `primary-strong`.
  - Destructive actions use the `destructive` red (#B42318), always with a text label and icon, so they are never confused with the chocolate primary or rose links.
- Fonts: Fredoka (headings), Nunito (body). Numbers use `tabular-nums` and are right-aligned in tables.
- Must work at **360 px, 768 px, 1280 px and 1920 px with no horizontal page overflow**. Wide tables become stacked cards on mobile (`ResponsiveTable`), or scroll inside their own container with a visible affordance.
- Accessibility: WCAG 2.2 AA, touch targets ≥ 44 px, visible focus, labelled inputs, errors linked with `aria-describedby`, never colour alone, `prefers-reduced-motion` respected.

## Subagents and skills

Defined in `.claude/agents/` and `.claude/skills/`:

| Agent | Role | Edits |
|---|---|---|
| `architect` | Design/schema/boundary/dependency review; recommends the smallest design | nothing (read-only) |
| `backend-engineer` | calc, schemas, queries, services, actions, Prisma, scripts | `src/features/*/{*.calc,schemas,queries,service,actions}.ts`, `src/lib/**`, `prisma/**`, `scripts/**`, `src/app/api/**`, unit + integration tests |
| `frontend-engineer` | pages, forms, tables, navigation, loading/error states | `src/app/**` (not `api/`), `src/components/**`, `src/features/*/components/**`, `globals.css`, e2e tests |
| `qa-engineer` | independent testing against the requirements | test files only |
| `security-reviewer` | independent security audit | security regression tests only |

Skill `/verify`: run after a feature, before completing a milestone and before release.
Skill `/ui-ux-engineer`: audit, design or polish a page, component or flow. UI: hierarchy, spacing, typography, tokens, component states, motion, brand. UX: flow, forms, feedback, copy, WCAG 2.2 AA, responsive, performance. It edits UI files only and proves fixes with screenshots and e2e at 360 and 1280.

Coordination rules:
- **Never run two agents that edit the same files at the same time.** Run editing agents sequentially (typically backend → frontend → qa → security), or in parallel only when their file sets are disjoint, or with `isolation: "worktree"`.
- QA and security review independently: give them the requirements and the diff, not the implementer's conclusions, and re-run checks rather than trusting reports.
- Defects found by qa/security go back to the owning engineer; reviewers don't patch production code.

## Working rules for Claude

- Before writing code, read the relevant ARCHITECTURE section and the current milestone.
- Write or update tests in the same change as the code. Domain maths uses test-first golden examples (ARCH §8.2).
- Testing rule (owner-approved, revised 2026-10-19): a milestone is one delivery round. While building, run the targeted unit/integration tests and the new or changed e2e specs at 360 and 1280 only. At the end of a milestone run `pnpm verify` and one independent QA pass (QA verifies every acceptance criterion and reports each defect with one failing test); after QA fixes, re-run only the affected tests. QA is scaled to risk: full for M8, one combined pass for M9 + M10, and with C3 for M11. Full `pnpm test:e2e` (4 widths) only at checkpoints C1 (after M6), C2 (after M8) and C3 (M11), with one security review at C2. DB guards only where stock or money is written. Plan progress: one short entry per milestone. **Never claim something is implemented, tested or passing unless you ran it and saw the result.** Report failures verbatim.
- Database changes always go through `prisma migrate dev --name <descriptive>`. Hand-written SQL (CHECKs, triggers) may be added to a new migration before it is first applied. Never edit an applied migration.
- Keep `docs/` in sync when a decision changes. Record the decision and the reason in ARCH §10 (Decision log). Update "Current milestone" above when a milestone starts or ends.
- Commit only when asked.
