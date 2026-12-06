# HARU: Project Instructions

HARU Cookies is a home cookie business in Sri Lanka. This repo is a pnpm monorepo with two Next.js apps that share one PostgreSQL database:

- `apps/admin`: the private admin (https://admin.harucookies.com, live since 2026-10-19). Ingredients, recipes, the recipe calculator, baking sessions, production costing, reports. Its own rules: `apps/admin/CLAUDE.md`.
- `apps/web`: the public site (https://harucookies.com). Ordering and payments are being built here. Its own rules: `apps/web/CLAUDE.md`.
- `packages/db` (`@haru/db`): the one Prisma schema, its migrations and the Prisma client.
- `packages/domain` (`@haru/domain`): Decimal maths, LKR money formatting, `ActionResult`, `DomainError`.

## Source of truth

1. `docs/STRUCTURE_AND_STACK.md`: the repo layout, the tech stack and why, the layers of a feature, and the rules for the public site (money, payments, security, testing). **Read it before any work on `apps/web`.**
2. `docs/ARCHITECTURE.md`: the admin. Business requirements (§0), exact formulas (§4), data model (§5), transactions (§6), UI tokens (§7), testing (§8), security (§9), decision log (§10). **Never contradict §0 or §4.** If a task seems to need that, stop and ask the owner.
3. The public site's own requirements, plan and decisions, once written, live in `docs/web/` (the person building it writes them with the owner). Follow its current step; don't build ahead of it.
4. Operations: `docs/DEPLOYMENT.md` (server, updates), `docs/OPERATIONS.md` (backups, restores, open production gaps in §8), `docs/SEO.md` (the public site on Google).

If documents disagree, flag the conflict instead of guessing.

**Deployment:** every push to `master` runs `.github/workflows/deploy.yml` (`pnpm verify` and the public site's browser tests on GitHub) and, if that passes, deploys **both apps live** to the owner's OVH VPS over SSH (`scripts/deploy.sh`, Docker Compose, Caddy). By hand on the server: `cd ~/HARU && git pull --ff-only && bash scripts/deploy.sh`. Mail to orders@harucookies.com gets an automatic reply from a Google Apps Script (`deploy/gmail-auto-reply.gs`), which is pasted into Apps Script by hand, not deployed with the apps.

## Stack

Next.js 16.4 (App Router, `cacheComponents`) · React 19 · TypeScript `strict` · PostgreSQL 16 · Prisma 7 · Better Auth (admin) · Tailwind CSS v4 · shadcn/ui (admin) · Zod · React Hook Form · decimal.js · Vitest · Playwright + @axe-core/playwright · pnpm workspaces · Docker Compose.

- Every dependency version is exact and written **once**, in the `catalog:` of `pnpm-workspace.yaml`; each `package.json` says `"catalog:"`. Add a dependency there first. Don't add a second framework, ORM, CSS approach or state library (`docs/STRUCTURE_AND_STACK.md` §4).
- Next 16.4 ships its docs in `node_modules/next/dist/docs/`. **Read them before using a Next API**: many changed in 16.x.
- One `.env` at the repo root for everything (`.env.example` documents the keys). Each app loads it through its `load-env.ts`.

## Commands

First run: `cp .env.example .env`, set `BETTER_AUTH_SECRET` in `.env` (`openssl rand -base64 32`), then `pnpm install && pnpm db:up && pnpm db:migrate && pnpm db:seed && pnpm admin:create`. Keep this list accurate.

```
pnpm dev                    # admin dev server (http://localhost:3000)
pnpm web:dev                # public site dev server (http://127.0.0.1:4321)
pnpm web:build / web:start  # public site production build / serve it on 4321
pnpm db:up                  # start local Postgres (docker compose; creates haru + haru_test)
pnpm db:migrate --name <x>  # change the schema: prisma migrate dev in packages/db
pnpm db:deploy              # apply pending migrations (prisma migrate deploy)
pnpm db:generate            # regenerate the Prisma client
pnpm db:seed                # seed sample data (dev only)
pnpm admin:create           # create an admin (interactive, password not echoed); add --reset to reset one
pnpm health                 # env + DB + pending-migration check; `pnpm health http://localhost:3000` also checks a running admin
pnpm backup                 # pg_dump + cookie images into backups/haru-<time>/ (docs/OPERATIONS.md)
pnpm restore <folder>       # restore a backup (asks for the database name; RESTORE_DATABASE_URL to target another DB)
bash scripts/smoke.sh https://<site> [ip]  # outside check of a deployed site
pnpm icons                  # regenerate icons and logo sizes for both apps from apps/admin/public/brand/
pnpm format                 # prettier --write (format:check is part of verify)
pnpm lint                   # eslint, one config for the whole repo
pnpm typecheck              # every package
pnpm test                   # unit tests of every package, with coverage thresholds
pnpm test:integration       # vitest against the haru_test Postgres database
pnpm test:e2e               # admin playwright (4 viewports + axe + overflow checks), against haru_test
pnpm test:e2e:web           # public site playwright (4 viewports + axe + overflow checks)
pnpm verify                 # format:check + lint + typecheck + test + test:integration + build (both apps). Run before every push
```

Run one package's script with `pnpm --filter @haru/admin <script>` (or `@haru/web`, `@haru/db`, `@haru/domain`).

## Rules for both apps

- **Money and quantities are never JavaScript `number` in calculations.** Use `Decimal` from `@haru/domain/decimal`; format with `formatLKR` (`Rs. 1,234.50`). Money is stored as `Decimal(14,4)`, unit costs as `Decimal(18,8)`. Round only when persisting and for display (2 dp, half-up). Decimals cross to the client as strings.
- **The server is the authority.** Validate every input on the server with Zod, even if the client already did. Recompute every price, total and cost on the server; never trust totals from the client.
- **Feature layers** (`apps/<app>/src/features/<feature>/`): `*.calc.ts` pure logic (no I/O, no Prisma, no React, no `Date.now()`), unit tested · `schemas.ts` Zod schemas shared by forms and server · `queries.ts` reads and `service.ts` writes (`import "server-only"`; the only Prisma users besides `lib/db.ts`, `lib/auth/auth.ts`, `packages/db`, scripts and tests) · `actions.ts` thin Server Actions (validate → service → `ActionResult`) · `components/` UI only. Pages stay thin.
- **The two apps never import each other.** Shared code goes in `packages/`. Cross-feature use inside an app goes through the other feature's `service.ts`/`queries.ts`/`*.calc.ts` exports only.
- **Database changes** only through `pnpm db:migrate --name <descriptive>` on the local dev database. Hand-written SQL (CHECKs, triggers) may be added to a new migration before it is first applied. Never edit an applied migration. Add tables freely; changing or dropping the admin's tables or columns needs the owner's approval.
- **Ingredient stock changes only through `apps/admin/src/features/inventory/service.ts`**, with a `stock_movements` row in the same transaction, and is deducted only when a baking session is confirmed. Orders never change ingredient stock.
- **SQL:** Prisma's query API; tagged-template `$queryRaw` only where needed. **Never** `$queryRawUnsafe`/`$executeRawUnsafe` (lint-enforced).
- **Colours** only from each app's tokens in its `src/app/globals.css`. Never hard-code colour values in components (lint-enforced).
- Must work at **360, 768, 1280 and 1920 px with no horizontal page overflow**; WCAG 2.2 AA (touch targets ≥ 44 px, visible focus, labelled inputs, errors linked with `aria-describedby`, never colour alone, `prefers-reduced-motion`).
- Never log passwords, session tokens, cookies, card data, customers' personal details or full request bodies. Never commit `.env*` files except `.env.example`.
- Prefer Server Components; `"use client"` only for interactive pieces. Don't add abstractions (generic repositories, base classes, DI containers, event buses) unless the same code exists three times.

## Subagents and skills

Defined in `.claude/agents/` and `.claude/skills/`, for both apps:

| Agent | Role | Edits |
|---|---|---|
| `architect` | Design/schema/boundary/dependency review; recommends the smallest design | nothing (read-only) |
| `backend-engineer` | calc, schemas, queries, services, actions, route handlers, Prisma, packages, scripts | `apps/*/src/features/*/{*.calc,schemas,queries,service,actions}.ts`, `apps/*/src/lib/**`, `packages/**`, scripts, unit + integration tests |
| `frontend-engineer` | pages, forms, tables, navigation, loading/error states | `apps/*/src/app/**` (not route handlers), `apps/*/src/components/**`, `apps/*/src/features/*/components/**`, `globals.css`, e2e tests |
| `qa-engineer` | independent testing against the requirements | test files only |
| `security-reviewer` | independent security audit | security regression tests only |

Skill `/verify`: run after a feature and before release. Skill `/ui-ux-engineer`: audit, design or polish a page, component or flow (UI files only, proven with screenshots and e2e at 360 and 1280).

Coordination: never run two agents that edit the same files at the same time (run them in order: backend → frontend → qa → security, or in worktrees). QA and security get the requirements and the diff, not the implementer's conclusions. Defects go back to the owning engineer.

## Working rules for Claude

- Before writing code, read the relevant section of `docs/STRUCTURE_AND_STACK.md` or `docs/ARCHITECTURE.md`, and the app's `CLAUDE.md`.
- Follow SOLID, clean code (readable, maintainable, no duplicated code) and secure-coding practices in every change, as written in `docs/STRUCTURE_AND_STACK.md` §5.1 and §10.
- Write or update tests in the same change as the code. Pure logic is tested with hand-written expected values (golden examples), never values computed by the code under test.
- While building, run the targeted unit/integration tests and the new or changed e2e specs at 360 and 1280. Before pushing, run `pnpm verify`. Run the full e2e suite (`pnpm test:e2e`, `pnpm test:e2e:web`, 4 widths) before releasing a larger change.
- **Pushing to `master` deploys live.** Never push work that hasn't passed `pnpm verify`.
- **Never claim something is implemented, tested or passing unless you ran it and saw the result.** Report failures verbatim.
- Keep `docs/` in sync when a decision changes, with the reason (admin: ARCHITECTURE §10; public site: `docs/web/DECISIONS.md`).
- Commit only when asked.
