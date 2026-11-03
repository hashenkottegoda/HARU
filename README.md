<p align="center">
  <img src="public/brand/logo.png" alt="HARU Cookies" width="160">
</p>

<h1 align="center">HARU Admin</h1>

<p align="center"><i>The back office of a tiny cookie empire. 🍪</i></p>

HARU Cookies is a home-baked cookie business in Sri Lanka. This repo is its private admin
app: it knows what's in the pantry, what every recipe costs, and exactly how much butter
went into last Tuesday's choco chips. It's live at **https://admin.harucookies.com**, and the
public "coming soon" site lives at **https://harucookies.com** (a small Next.js app in `web/`,
exported as static files).

## What it does

| | |
|---|---|
| 🧈 **Inventory** | Ingredients in `g`, `ml` or `piece`, saved pack sizes and prices, stock valued by weighted-average cost. Every change lands in an append-only ledger. |
| 📖 **Recipes** | Cookie types with versioned recipes. Saving creates a new version; old ones are never edited, only archived. |
| 🧮 **Calculator** | "I want 48 cookies at 35 g each": scales the recipe, rounds eggs up (nobody cracks 1.4 eggs) and prices the batch. Never touches stock. |
| 🔥 **Baking sessions** | Plan a bake, confirm it, and the stock comes off in one safe transaction. Oven time is costed at Rs. 150/hour and shared by dough weight. |
| 📊 **Dashboard & reports** | Low-stock alerts, stock value, cost per cookie by type, and 8 read-only reports with date ranges, all in LKR (`Rs. 1,234.50`). |

Out of scope for now: storefront, ordering, payments and accounting. The cookies sell
themselves (for now).

## Kitchen rules

The non-negotiables, in short (the full list and exact formulas: `CLAUDE.md` and
`docs/ARCHITECTURE.md` §4):

- Money and quantities are `Decimal`, never JavaScript `number`. Rounding happens only when
  saving and when showing.
- Stock never goes negative and only moves through `features/inventory/service.ts`.
- Confirming a bake is idempotent: clicking twice doesn't bake twice.
- Every action checks you're an admin on the server. There's no public sign-up.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript (strict) · PostgreSQL 16 · Prisma 7 ·
Better Auth · Tailwind CSS 4 + shadcn/ui · Zod · React Hook Form · decimal.js · Vitest ·
Playwright + axe · pnpm · Docker.

## Quick start

You need Node 22 (`>=22.12`), pnpm 11 and Docker.

```bash
cp .env.example .env              # then set BETTER_AUTH_SECRET: openssl rand -base64 32
pnpm install
pnpm site:install                  # the public site's own dependencies (web/)
pnpm db:up                        # Postgres in Docker (haru + haru_test)
pnpm db:migrate && pnpm db:seed   # schema + sample pantry
pnpm admin:create                 # your login (password isn't echoed)
pnpm dev                          # http://localhost:3000
```

## Everyday commands

| Command | What it does |
|---|---|
| `pnpm dev` | Start the dev server |
| `pnpm test` | Unit tests for the pure maths, with coverage |
| `pnpm test:integration` | Tests against the `haru_test` database |
| `pnpm test:e2e` | Playwright at 4 screen widths, with accessibility checks |
| `pnpm verify` | Format, lint, types, unit + integration tests, build and the public site's export. Run it before you call anything done |
| `pnpm health` | Check env, database and pending migrations |
| `pnpm backup` / `pnpm restore <folder>` | Database + cookie images, out and back in |
| `pnpm site:install` / `site:dev` / `site:build` | The public site in `web/`: install, dev server on port 4321, static export |
| `pnpm test:site` | Playwright against the built public site |

The full list is in `CLAUDE.md`.

## Where things live

```
src/features/<feature>/   inventory, recipes, calculator, baking, reports, settings, auth
  *.calc.ts               pure maths, golden-example tests
  schemas.ts              Zod, shared by forms and server
  queries.ts, service.ts  the only code that talks to Prisma
  actions.ts              Server Actions: admin check → validate → service
  components/             UI only
prisma/                   schema, migrations, seed
web/                      the public site: its own small Next.js app, exported as static files
deploy/                   Caddy, nginx and the Gmail auto-reply script
scripts/                  deploy, backup, restore, health, smoke tests
docs/                     the plan, the architecture and the runbooks
```

## Shipping it

Every push to `master` runs `pnpm verify` on GitHub and, only if that passes, deploys to the
server over SSH (`.github/workflows/deploy.yml`). The app and its database run in Docker
behind Caddy on a small OVH VPS.

Customers who email `orders@harucookies.com` get a friendly "we got your message" reply
from a free Gmail Apps Script (`deploy/gmail-auto-reply.gs`).

## Read more

| Doc | For |
|---|---|
| `HARU_Admin_System_Plan.md` | The business requirements (the boss of all docs) |
| `docs/ARCHITECTURE.md` | Data model, formulas, UI tokens, security, decision log |
| `docs/IMPLEMENTATION_PLAN.md` | Milestones and what's next |
| `docs/DEPLOYMENT.md` | Server setup, updates, domains and the email auto-reply |
| `docs/OPERATIONS.md` | Backups, restores and routine care |
| `docs/SEO.md` | Getting the public page found on Google |

---

<p align="center">Private project · Made with butter in Sri Lanka 🇱🇰</p>
