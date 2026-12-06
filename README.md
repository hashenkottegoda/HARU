<p align="center">
  <img src="apps/admin/public/brand/logo.png" alt="HARU Cookies" width="160">
</p>

<h1 align="center">HARU</h1>

<p align="center"><i>The back office of a tiny cookie empire. 🍪</i></p>

HARU Cookies is a home-baked cookie business in Sri Lanka. This repo holds its two web apps:

- **The admin** (`apps/admin`, live at **https://admin.harucookies.com**): the private back
  office. It knows what's in the pantry, what every recipe costs, and exactly how much butter
  went into last Tuesday's choco chips.
- **The public site** (`apps/web`, live at **https://harucookies.com**): where customers meet
  the cookies. Ordering and payments are being built here.

**Building the public site? Start with [`docs/STRUCTURE_AND_STACK.md`](docs/STRUCTURE_AND_STACK.md).**

## What it does

| | |
|---|---|
| 🧈 **Inventory** | Ingredients in `g`, `ml` or `piece`, saved pack sizes and prices, stock valued by weighted-average cost. Every change lands in an append-only ledger. |
| 📖 **Recipes** | Cookie types with versioned recipes. Saving creates a new version; old ones are never edited, only archived. |
| 🧮 **Calculator** | "I want 48 cookies at 35 g each": scales the recipe, rounds eggs up (nobody cracks 1.4 eggs) and prices the batch. Never touches stock. |
| 🔥 **Baking sessions** | Plan a bake, confirm it, and the stock comes off in one safe transaction. Oven time is costed at Rs. 150/hour and shared by dough weight. |
| 📊 **Dashboard & reports** | Low-stock alerts, stock value, cost per cookie by type, and 8 read-only reports with date ranges, all in LKR (`Rs. 1,234.50`). |

Coming next, on the public site: ordering and payments. Accounting stays out of scope.

## Kitchen rules

The non-negotiables, in short (the full list and exact formulas: `CLAUDE.md` and
`docs/ARCHITECTURE.md` §4):

- Money and quantities are `Decimal`, never JavaScript `number`. Rounding happens only when
  saving and when showing.
- Stock never goes negative and only moves through `apps/admin/src/features/inventory/service.ts`.
- Confirming a bake is idempotent: clicking twice doesn't bake twice.
- Every action checks you're an admin on the server. There's no public sign-up.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript (strict) · PostgreSQL 16 · Prisma 7 ·
Better Auth · Tailwind CSS 4 + shadcn/ui · Zod · React Hook Form · decimal.js · Vitest ·
Playwright + axe · pnpm workspaces · Docker. Same versions in both apps (the catalog in
`pnpm-workspace.yaml`). The full stack and the reasons: `docs/STRUCTURE_AND_STACK.md`.

## Quick start

You need Node 22 (`>=22.12`), pnpm 11 and Docker.

```bash
cp .env.example .env              # then set BETTER_AUTH_SECRET: openssl rand -base64 32
pnpm install
pnpm db:up                        # Postgres in Docker (haru + haru_test)
pnpm db:migrate && pnpm db:seed   # schema + sample pantry
pnpm admin:create                 # your login (password isn't echoed)
pnpm dev                          # admin at http://localhost:3000
pnpm web:dev                      # public site at http://127.0.0.1:4321
```

## Everyday commands

| Command | What it does |
|---|---|
| `pnpm dev` / `pnpm web:dev` | Start the admin / public site dev server |
| `pnpm test` | Unit tests for the pure maths, with coverage |
| `pnpm test:integration` | Tests against the `haru_test` database |
| `pnpm test:e2e` / `pnpm test:e2e:web` | Playwright at 4 screen widths, with accessibility checks (admin / public site) |
| `pnpm verify` | Format, lint, types, unit + integration tests and both builds. Run it before you call anything done |
| `pnpm health` | Check env, database and pending migrations |
| `pnpm backup` / `pnpm restore <folder>` | Database + cookie images, out and back in |
| `pnpm db:migrate --name <change>` | Change the database schema (`packages/db`) |

The full list is in `CLAUDE.md`.

## Where things live

```
apps/admin/               the admin (Next.js)
apps/web/                 the public site (Next.js)
  src/features/<feature>/ the same layers in both apps:
    *.calc.ts             pure logic, unit tested
    schemas.ts            Zod, shared by forms and server
    queries.ts, service.ts  the only code that talks to the database
    actions.ts            Server Actions: (admin check →) validate → service
    components/           UI only
packages/db/              the one database schema, migrations and Prisma client
packages/domain/          Decimal maths, LKR money, ActionResult (shared)
deploy/                   Caddy and the Gmail auto-reply script
scripts/                  deploy, backup, restore, smoke tests
docs/                     structure and stack, the admin's architecture, the runbooks
```

## Shipping it

Every push to `master` runs `pnpm verify` on GitHub and, only if that passes, deploys both
apps to the server over SSH (`.github/workflows/deploy.yml`). The two apps and their database
run in Docker behind Caddy on a small OVH VPS.

Customers who email `orders@harucookies.com` get a friendly "we got your message" reply
from a free Gmail Apps Script (`deploy/gmail-auto-reply.gs`).

## Read more

| Doc | For |
|---|---|
| `docs/STRUCTURE_AND_STACK.md` | Start here: the repo layout, the tech stack and the rules for the public site |
| `docs/ARCHITECTURE.md` | The admin: business rules, data model, formulas, UI tokens, security, decision log |
| `docs/DEPLOYMENT.md` | Server setup, updates, domains and the email auto-reply |
| `docs/OPERATIONS.md` | Backups, restores and routine care |
| `docs/SEO.md` | Getting the public page found on Google |

---

<p align="center">Private project · Made with butter in Sri Lanka 🇱🇰</p>
