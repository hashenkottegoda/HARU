# HARU: Repo Structure and Tech Stack

**Start here** if you are building the public site: the cookie pages, ordering and payments.

This document explains how the repo is organised, which technologies to use and why, and the
rules that keep the public site consistent with the admin app that is already live. It does
**not** say what to build or in what order. The order flow, the pages and the plan are yours
to design (see [§12](#12-planning-your-work)).

> **To every coding agent (Claude Code or any other) and every person writing code here:**
> follow the SOLID principles, clean-code practices (readable, maintainable, no duplicated
> code) and secure-coding practices in **every** change. They are spelled out for this repo in
> [§5.1](#51-code-quality-solid-and-clean-code) and [§10](#10-security-rules-for-the-public-site).
> Code that works but breaks them is not finished.

---

## Contents

1. [What already exists](#1-what-already-exists)
2. [The repo at a glance](#2-the-repo-at-a-glance)
3. [Why it is structured this way](#3-why-it-is-structured-this-way)
4. [The tech stack](#4-the-tech-stack)
5. [How a feature is built (the layers)](#5-how-a-feature-is-built-the-layers)
   - [5.1 Code quality: SOLID and clean code](#51-code-quality-solid-and-clean-code)
6. [The sample feature: `/cookies/`](#6-the-sample-feature-cookies)
7. [Data, money and the database](#7-data-money-and-the-database)
8. [Payments (recommended approach)](#8-payments-recommended-approach)
9. [Customers, email and abuse protection](#9-customers-email-and-abuse-protection)
10. [Security rules for the public site](#10-security-rules-for-the-public-site)
11. [Testing](#11-testing)
12. [Planning your work](#12-planning-your-work)
13. [Daily workflow](#13-daily-workflow)
14. [Working with Claude Code in this repo](#14-working-with-claude-code-in-this-repo)

---

## 1. What already exists

| | Address | Folder | Status |
|---|---|---|---|
| **Admin app** | https://admin.harucookies.com | `apps/admin` | Live since October 2026. Ingredients, recipes, the recipe calculator, baking sessions, production costs, reports. Private: only signed-in admins. |
| **Public site** | https://harucookies.com | `apps/web` | Live. A home page, a `/connect/` page (for the QR code on the thank-you card) and `/cookies/`, a sample page that lists cookie types from the database. **This is where ordering and payments will be built.** |
| **Database** | none (server only) | `packages/db` | One PostgreSQL database that both apps use. |

Both apps run on one small server (an OVH VPS) in Docker, behind Caddy, which handles HTTPS.
**Every push to `master` is tested on GitHub and, if the tests pass, deployed live**, both
apps at once (`.github/workflows/deploy.yml`). So `master` must always work: see [§13](#13-daily-workflow).

## 2. The repo at a glance

```
HARU/
├─ apps/
│  ├─ admin/                  the admin app (Next.js). Read docs/ARCHITECTURE.md before changing it
│  │  ├─ src/app/             pages and routes
│  │  ├─ src/features/        one folder per feature: inventory, recipes, baking, …
│  │  ├─ src/components/      shared UI (shadcn/ui in components/ui)
│  │  ├─ src/lib/             auth, env, db client, units
│  │  ├─ scripts/             admin:create, health, seed, icons
│  │  └─ tests/               unit, integration (real Postgres) and e2e (Playwright)
│  └─ web/                    the public site (Next.js), yours to build on
│     ├─ src/app/             pages and routes: /, /connect/, /cookies/
│     ├─ src/features/        one folder per feature (cookies is the sample)
│     ├─ src/components/      header, footer, the video reel, icons
│     ├─ src/lib/             db client, env, security headers, SEO, brand colour
│     ├─ public/              images, video, logos (served as files)
│     └─ tests/               unit and e2e (Playwright)
├─ packages/
│  ├─ db/                     @haru/db: the ONE database schema, its migrations, the Prisma client
│  │  └─ prisma/              schema.prisma, migrations/
│  └─ domain/                 @haru/domain: Decimal maths, LKR money formatting, ActionResult, DomainError
├─ scripts/                   server scripts: deploy, backup, restore, smoke test
├─ deploy/                    Caddy config, the Gmail auto-reply script
├─ docs/                      this file, ARCHITECTURE (admin), DEPLOYMENT, OPERATIONS, SEO
├─ pnpm-workspace.yaml        the workspace and the version catalog (every dependency version)
├─ eslint.config.mjs          one lint config for everything
├─ tsconfig.base.json         shared TypeScript settings
├─ .env.example               copy to .env (one .env for the whole repo)
└─ CLAUDE.md                  instructions for Claude Code (each app has its own CLAUDE.md too)
```

How the pieces depend on each other:

```
apps/admin ──┐                ┌── packages/db      (schema, migrations, Prisma client)
             ├── import ──────┤
apps/web ────┘                └── packages/domain  (Decimal, money, ActionResult)

apps/admin  ✗  apps/web       the two apps never import each other's code
```

## 3. Why it is structured this way

**One repo, two apps, shared packages** (a "monorepo" with pnpm workspaces).

- **One database, one schema.** Orders will refer to things the admin already manages
  (cookie types, recipes, costs), and the admin will need to see orders. With one schema in
  `packages/db`, both apps always agree on what the tables look like, and a migration is made
  once.
- **Two apps, not one.** The public site is open to everyone on the internet; the admin holds
  the business's private data. Keeping them as separate apps (separate servers, separate
  containers) means public code can never accidentally ship an admin page, and each can be
  changed, tested and deployed on its own.
- **Shared money rules.** Prices and totals must be calculated the same way everywhere.
  `packages/domain` holds the Decimal maths and the `Rs. 1,234.50` formatting, so both apps
  use the exact same code.
- **One set of versions.** Every dependency version is written once, in the `catalog:` section
  of `pnpm-workspace.yaml`. Each `package.json` says `"next": "catalog:"` instead of a version.
  So the two apps can't drift apart (for example, one on Next 16 and the other on Next 17).
- **One set of rules.** One ESLint config, one Prettier config, one TypeScript base config and
  one `pnpm verify` for everything.

The admin's design is documented in [`ARCHITECTURE.md`](ARCHITECTURE.md). The public site
follows the same patterns, so reading ARCHITECTURE §1 to §3 and §9 is the fastest way to
understand how code here is written.

## 4. The tech stack

These are **decided**. Use them; don't add alternatives. They are the same as the admin's, so
anyone who knows one app knows the other.

| What | Use | Version | Why / notes |
|---|---|---|---|
| Framework | **Next.js** (App Router) | 16.4.2 | Pages, Server Components, Server Actions and API routes in one. This version changed many APIs: read the bundled docs in `node_modules/next/dist/docs/` before using one (§14). `cacheComponents` is on. |
| UI library | **React** | 19.3.1 | Prefer Server Components. Use `"use client"` only for interactive parts (forms, menus, the cart). |
| Language | **TypeScript**, `strict` | 6.0.3 | Shared settings in `tsconfig.base.json`. No `any` without a comment saying why. |
| Database | **PostgreSQL** | 16 | Locally in Docker (`pnpm db:up`), with a separate `haru_test` database for tests. |
| Database access | **Prisma** (`@haru/db`) | 7.10.1 | Typed queries and migrations. Raw SQL only as a tagged template (`` db.$queryRaw`…` ``), never `$queryRawUnsafe`. |
| Validation | **Zod** | 4.6.7 | Every input from a URL, form or request body is parsed with a Zod schema on the server. |
| Forms | **React Hook Form** + `@hookform/resolvers` | 7.90.0 / 5.9.1 | The same Zod schema validates in the browser (for quick feedback) and on the server (the authority). Add these to `apps/web` when you build the first form. |
| Money and quantities | **decimal.js** via `@haru/domain` | 10.6.0 | **Never** JavaScript `number` for money. See [§7](#7-data-money-and-the-database). |
| Styling | **Tailwind CSS v4**, plus the site's existing CSS | 4.3.3 | Set up in `apps/web/src/app/globals.css`, using the site's colour tokens (`bg-cream`, `text-choc`, `bg-pink`…). Never write a colour value in a component (lint-enforced). |
| Components | **shadcn/ui** (optional) | 4.22.0 | The admin uses it. If you add it to the public site, copy components in with the shadcn CLI so the code is ours, and restyle them with the site's tokens. |
| Icons | `lucide-react`, or the site's own SVG sprite (`src/components/Icons.tsx`) | 1.58.0 | |
| Unit tests | **Vitest** | 5.0.5 | For pure logic (`*.calc.ts`) and source checks. |
| Browser tests | **Playwright** + **@axe-core/playwright** | 1.64.1 / 4.14.0 | Every page at 360, 768, 1280 and 1920 px, with accessibility checks. |
| Package manager | **pnpm** (workspaces) | 11.10.0 | Node 22 (`.nvmrc`). |
| Hosting | Docker Compose on the VPS, Caddy for HTTPS | | Already set up. See `docs/DEPLOYMENT.md`. |

**Recommended, to be confirmed by you and the owner** (details in §8 and §9):

| What | Recommendation | Alternatives |
|---|---|---|
| Payment gateway | **PayHere** (payhere.lk) | WebXPay, a bank card gateway (Sampath, Commercial Bank, HNB), Koko or Mintpay for pay-later |
| Customer login | **Guest checkout first** (no accounts) | Customer accounts later, with a separate Better Auth setup |
| Order emails | **Resend** | Postmark, Amazon SES |
| Bot protection on forms | **Cloudflare Turnstile** | hCaptcha |

**Don't add** (it would split the project into two ways of doing the same thing):

- a separate backend server or API (Express, NestJS, Fastify…): Next.js Server Actions and
  route handlers are the backend;
- another ORM or query builder (Drizzle, TypeORM, Knex…), or a second database;
- another CSS approach (styled-components, CSS-in-JS, Bootstrap, MUI, Chakra…);
- global state libraries (Redux, Zustand…) before there is a real need: server data comes from
  Server Components, and a cart can start as React state plus a cookie or the database;
- Stripe: it doesn't accept merchants in Sri Lanka.

**Adding a dependency.** Add its exact version to the `catalog:` in `pnpm-workspace.yaml`,
then `"name": "catalog:"` in the app's `package.json`, then `pnpm install`. No `^` or `~`. Pick
well-known, maintained packages, and say why in the commit message.

## 5. How a feature is built (the layers)

Every feature (catalog, cart, orders, payments…) is a folder in `apps/web/src/features/`, with
the same files as in the admin. Each file has one job:

| File | Job | May use | Must not |
|---|---|---|---|
| `<name>.calc.ts` | **Pure** logic: prices, totals, availability, wording. Unit tested. | `@haru/domain`, other `*.calc.ts` | the database, React, `fetch`, files, `Date.now()` (pass the time in) |
| `schemas.ts` | Zod schemas for every input, shared by forms and the server | `zod` | the database, React |
| `queries.ts` | Reads from the database. Starts with `import "server-only"`. | `getDb()`, own `*.calc.ts` | React |
| `service.ts` | Writes, each in one database transaction. Starts with `import "server-only"`. | `getDb()`, own `*.calc.ts` | React |
| `actions.ts` | Server Actions (form submits): validate with Zod, then call the service | own `schemas.ts`, own `service.ts` | the database directly, business logic |
| `components/` | UI only | own `schemas.ts`, `*.calc.ts` for live previews only | the database, `queries.ts`/`service.ts` in client components |

Pages in `src/app/` stay thin: they call a query and pass plain data to a component.

**A Server Action always has this shape** (the admin's version also checks the admin first):

```ts
"use server";
export async function placeOrder(input: unknown): Promise<ActionResult<{ orderId: string }>> {
  const parsed = placeOrderSchema.safeParse(input); // 1. validate everything
  if (!parsed.success) return validationFailed(parsed.error);
  return ordersService.placeOrder(parsed.data); // 2. the service recomputes prices and saves
}
```

`ActionResult` and `DomainError` come from `@haru/domain`. Expected problems ("this cookie is
sold out") are returned as results, not thrown.

**Rules the linter enforces** (`pnpm lint`): the database is imported only in `queries.ts`,
`service.ts` and `lib/db.ts`; no colour values in components; no `Number()`, `parseInt()` or
`parseFloat()` in `*.calc.ts`; raw SQL only as a tagged template.

### 5.1 Code quality: SOLID and clean code

Every change must follow these. When a rule here and "the quickest way" disagree, this wins.

**SOLID, as it applies in this repo** (functions and modules, not class hierarchies):

| Principle | What it means here |
|---|---|
| **S**ingle responsibility | One job per file and per function. The layers in §5 are this rule: pricing logic in `*.calc.ts`, validation in `schemas.ts`, database work in `queries.ts`/`service.ts`, UI in `components/`. A function that validates, calculates *and* saves is three functions. |
| **O**pen/closed | Add behaviour by adding code, not by editing working code everywhere. Example: a new delivery option or payment method is a new entry in a typed map or a new module behind the same function signature, not another `if` in five files. |
| **L**iskov substitution | Anything that implements a shared shape must honour it fully. Example: every payment gateway adapter returns the same result type and throws/returns errors the same way, so the order service never needs to know which gateway it is. |
| **I**nterface segregation | Small, specific types and props. Pass a component only the fields it shows (not a whole database row); a query returns only the columns its page needs. |
| **D**ependency inversion | Business logic depends on simple inputs, not on infrastructure. `*.calc.ts` gets data and the current time as arguments; services talk to outside systems (gateway, email) through a small module of their own (e.g. `src/lib/payhere.ts`), so they can be replaced and tested. |

**Readable and maintainable**

- Clear names that say what a thing is in business terms (`orderTotal`, `isSoldOut`), not
  `data`, `temp`, `x`. Functions are verbs, booleans read as questions.
- Short functions with early returns instead of deep nesting. If you need a comment to explain
  *what* a block does, extract it into a well-named function. Comments explain *why*.
- TypeScript `strict` with real types: no `any`, no `as` casts to silence errors, no
  `@ts-ignore` / `eslint-disable` without a written reason. Let Zod infer input types
  (`z.infer`) instead of writing them twice.
- Handle errors on purpose: expected problems return an `ActionResult` with a message the
  customer understands; unexpected ones are thrown and logged without personal data. Never
  swallow an error with an empty `catch`.
- Follow the existing patterns (the `/cookies/` sample, the admin's features) before inventing
  a new one. Consistency is more valuable than a clever alternative.
- No dead code, commented-out code, unused exports, `console.log` left behind or TODOs without
  an owner and a reason. `pnpm lint` and `pnpm format` must be clean.

**No duplicated code (DRY), without over-engineering**

- Before writing a helper, search for one: `@haru/domain` (money, Decimal, results, errors),
  `apps/web/src/lib/`, the feature's own `*.calc.ts`. Reuse it.
- A rule lives in exactly one place: one price calculation, one Zod schema shared by the form
  and the server, one place for each constant (delivery fee, order limits) instead of numbers
  repeated in several files.
- Code shared by both apps goes in `packages/`, never copied between `apps/admin` and `apps/web`.
- But don't build abstractions in advance (generic repositories, base classes, factories,
  event buses). Extract shared code when the same thing exists **three** times, or when it is a
  business rule that must never differ. Simple and duplicated twice beats clever and wrong.

**Proven by tests.** Every change comes with tests in the same commit (§11). Pure logic is
tested with hand-written expected values. Code that is hard to test is usually breaking one of
the rules above: fix the design, not the test.

## 6. The sample feature: `/cookies/`

A small, working example of every layer, live at https://harucookies.com/cookies/. Copy its
pattern; change or delete it when you design the real pages.

| File | What it shows |
|---|---|
| `src/features/cookies/cookies.calc.ts` | Pure shaping logic (`toCookieCard`, `summarise`) with its unit tests beside it (`cookies.calc.test.ts`) |
| `src/features/cookies/schemas.ts` | A Zod schema for a value from the URL |
| `src/features/cookies/queries.ts` | Database reads with Prisma, returning plain data |
| `src/features/cookies/components/CookieGrid.tsx` | A UI component that only renders what it's given |
| `src/app/cookies/page.tsx` | A thin page: static heading, plus the list read from the database on each request inside `<Suspense>` (`await connection()`, needed because the build has no database) |
| `src/app/cookies/[id]/image/route.ts` | A route handler: validate the id with Zod, then read |
| `tests/e2e/cookies.spec.ts` | A browser test: renders, passes axe, no sideways scroll, refuses bad ids |

It reads the admin's `recipes` table (cookie types that aren't archived and have a saved
recipe). That table has no price and no "show on the site" switch: whether to add a
`products` table (price, photos, availability, display order) is one of the first design
decisions for ordering.

## 7. Data, money and the database

**Money.** Prices are in Sri Lankan rupees, shown as `Rs. 1,234.50` (`formatLKR` in
`@haru/domain/money`). Money is **never** a JavaScript `number` in a calculation, because
`0.1 + 0.2` isn't `0.3`. Use `Decimal` from `@haru/domain/decimal`. Store money as
`Decimal(14,4)` columns. Send money to the browser as a **string**, never as a `Decimal` object
(React can't pass it to a client component). Round only when saving and when showing.

**The server decides every price and total.** The browser may show a preview, but on submit the
server reads the prices from the database and recalculates everything. Never trust a price, a
total or a discount sent by the browser.

**Changing the database.**

1. Edit `packages/db/prisma/schema.prisma`.
2. Run `pnpm db:migrate --name <what_changed>` (for example `--name add_orders`). This writes
   a migration in `packages/db/prisma/migrations/` and applies it locally.
3. Commit the schema and the migration together. On deploy, the server applies it
   automatically before starting the apps.

Rules:

- **Never edit a migration that has been pushed.** Make a new one.
- **Add, don't change.** New tables (orders, payments…) are fine. Changing or removing the
  admin's tables or columns can break the live admin: ask the owner and read
  `docs/ARCHITECTURE.md` §5 first.
- Tables use `snake_case` names (`@@map("order_items")`), IDs are `@default(uuid(7))`, and
  timestamps are `@db.Timestamptz(3)`, like the existing tables.
- The admin's existing business rules stay true (`docs/ARCHITECTURE.md` §0 and §4). In
  particular: **ingredient stock changes only when the admin confirms a baking session**,
  through the admin's inventory service. Placing an order must not change `ingredients` or
  `stock_movements`. If orders need their own "how many can we sell" number, that is a new
  design decision to agree with the owner.

**Order screens in the admin.** Managing orders in https://admin.harucookies.com is part of
this work: add an `orders` feature to `apps/admin/src/features/` following ARCHITECTURE §3.
Every admin page, action and route checks the admin with `requireAdmin()`. Don't change how
the existing admin features (stock, recipes, calculator, baking, costing, reports) behave.

## 8. Payments (recommended approach)

**Recommended gateway: PayHere.** It is the most widely used gateway in Sri Lanka, takes
local and international cards and mobile wallets, and pays out in LKR. Customers pay on
**PayHere's own checkout page**, so card numbers never reach our server. That keeps us out of
most card-security (PCI) work. Confirm the choice, the fees and the payout terms with the owner
before building; the alternatives are in §4.

These rules apply whichever gateway is chosen:

1. **Create the order first**, with its total calculated on the server and saved, status
   "awaiting payment". Then send the customer to the gateway with that order's id and amount.
2. **Only the gateway's server-to-server notification marks an order paid** (PayHere calls
   it `notify_url`). Check its signature with the merchant secret, and check that the amount
   and currency match the saved order. The customer's browser coming back to a "thank you"
   page proves nothing: show "we're confirming your payment" until the notification arrives.
3. **Handle every notification exactly once.** The gateway may send the same one twice. Save
   each notification with a unique key (the gateway's payment id) and change the order's
   status with a conditional update (`WHERE status = 'AWAITING_PAYMENT'`), so a repeat does
   nothing. The admin's baking confirmation works this way (ARCHITECTURE §6.2).
4. **Keep a record of every payment event** (received, verified, failed, refunded), never
   overwriting earlier ones.
5. **Build against the sandbox** (PayHere has one) and keep the merchant secret only in
   `.env` (add the key to `.env.example` with an empty value, never the real value).
6. The notification is a route handler (for example `src/app/api/payments/notify/route.ts`):
   it is the one place that accepts requests from outside the site, so validate everything
   and log only what's needed (never the full body).
7. **Allow the gateway in the security headers.** In `src/lib/security-headers.ts`, add the
   gateway's checkout address to `form-action` (if the site sends customers there with a
   form), and nothing broader.

## 9. Customers, email and abuse protection

**Customer accounts.** Recommended: start with **guest checkout**. The customer enters a name,
phone, email and delivery details, and can look up an order later with its order number plus
their email (or a link sent by email). If accounts are added later, use **Better Auth** (as
the admin does) with a **separate setup and separate tables** for customers. Never let a
customer session work in the admin, and never put customers in the admin's `users` table.

**Email.** Order confirmations and status emails go through a transactional email service
(recommended: **Resend**), sent from `orders@harucookies.com` (its DNS records are set up in
Cloudflare; ask the owner). Today, mail to that address gets an automatic reply from a Google
Apps Script (`deploy/gmail-auto-reply.gs`); check that the two don't confuse customers.

**Abuse protection.** The order form is the first public form that writes to the database.
Protect it with **Cloudflare Turnstile** (checked on the server) and a rate limit per IP
address and per phone/email, the way the admin limits sign-in attempts (ARCHITECTURE §9,
D-25).

**Personal data.** Collect only what delivery needs, never log it, and say on the site how
it is used.

## 10. Security rules for the public site

- **Validate every input on the server with Zod**, even if the browser already did.
- **Recalculate every price and total on the server** (§7).
- **Security headers** are set in `src/lib/security-headers.ts` and tested in
  `tests/unit/site-sources.test.ts`. Change them only there. Never allow `*`,
  `'unsafe-eval'` in production, or other sites without a reason.
- **Secrets** only in `.env` (never committed). Document each new key in `.env.example`.
- **Never log** passwords, card data, session tokens, full request bodies or customers'
  personal details.
- **Database access** only in `queries.ts` and `service.ts` (lint-enforced). Raw SQL only as
  a tagged template.
- The public site reads the admin's data. **Never expose admin-only data** on a public page or
  route: select only the columns a page needs (never `select *` into a page).
- The admin's own rules (`requireAdmin()` everywhere, no public sign-up) stay as they are.

**General secure-coding practices** (OWASP Top 10 as the checklist), on top of the rules above:

- **Treat everything from the browser as hostile**: form fields, query strings, cookies,
  headers, file uploads and the gateway's return URL. Validate type, length and format with
  Zod; reject unknown fields; never use input to build file paths, SQL or HTML.
- **Least privilege**: a public page, route or action can do only what a customer needs. A
  customer can see only their own order (use unguessable IDs or a signed token, never a
  counting number). Admin features stay behind `requireAdmin()` in `apps/admin`.
- **No injection**: Prisma's query API or tagged-template SQL only; never `dangerouslySetInnerHTML`
  with user text; React escapes output, so keep it that way.
- **Protect the forms**: Server Actions get Next.js's built-in origin checks; add bot
  protection (Turnstile) and rate limits on anything a stranger can submit. Make repeated
  submits safe (idempotency) so a double click never creates two orders or two payments.
- **Payments**: follow §8 exactly. Verify every gateway notification's signature and amount,
  compare secrets with a constant-time check, and never trust the browser's "success" page.
- **Fail safely**: error pages and messages never show stack traces, SQL, internal IDs or
  secrets. Log enough to debug (order ID, error type), never personal or card data.
- **Dependencies**: add as few as possible, only well-maintained ones, with exact versions in
  the catalog. Check `pnpm audit` before adding one and before releases.
- **Secrets**: only in `.env` on the machine that needs them, never in code, logs, test files,
  screenshots or commit messages; anything sent to the browser is public.
- Run the `security-reviewer` agent on every feature that handles orders, customer data or
  payments, and fix what it finds before pushing.

## 11. Testing

| Kind | Where | Run | What to test |
|---|---|---|---|
| Unit | beside the code (`*.calc.test.ts`), `tests/unit/` | `pnpm test` | Every `*.calc.ts`: prices, totals, rounding, status rules. Write the expected numbers by hand, never computed by the code under test. Coverage must stay ≥ 95 %. |
| Integration | `apps/admin/tests/integration/` (admin) | `pnpm test:integration` | Services against the real `haru_test` database: transactions, double submissions, payment notifications. Add an `apps/web` integration setup when the first `service.ts` arrives (copy the admin's `vitest.config.ts` "integration" project). |
| Browser (e2e) | `apps/web/tests/e2e/` | `pnpm test:e2e:web` | Every page at 360, 768, 1280 and 1920 px: no sideways scroll, axe passes, the main flows work (browse → order → pay with the sandbox). |
| Everything | | `pnpm verify` | Format, lint, types, unit and integration tests and both builds. Run it before every push. |

The tests that matter most for ordering: totals are calculated on the server, a double click
doesn't create two orders, a repeated payment notification doesn't pay twice, a forged
notification (wrong signature or amount) is refused, and nothing on the public site shows
admin-only data.

## 12. Planning your work

This document deliberately has no requirements or plan. Before writing ordering code:

1. **Write the requirements with the owner**: what customers can order (single cookies,
   boxes, gift tins?), prices, delivery or pick-up, areas and fees, order times and limits,
   payment methods, what the owner needs to see and do in the admin, the emails, refunds and
   cancellations.
2. **Write your plan** in `docs/web/` (for example `docs/web/REQUIREMENTS.md` and
   `docs/web/PLAN.md`), in small steps that each end with something working and tested. Ask
   the owner to approve the requirements.
3. **Record decisions** with the reason, in `docs/web/DECISIONS.md` (the admin's decision log in
   ARCHITECTURE §10 shows the format). Add a pointer to new docs in `CLAUDE.md` and
   `apps/web/CLAUDE.md`, so Claude Code reads them.
4. **Before taking real payments**, settle the open server items in `docs/OPERATIONS.md` §8
   with the owner (alerts when the site is down, SSH hardening, log rotation): with real
   money involved they matter.

## 13. Daily workflow

First time (Node 22, pnpm 11 and Docker installed):

```bash
cp .env.example .env               # then set BETTER_AUTH_SECRET: openssl rand -base64 32
pnpm install
pnpm db:up                         # PostgreSQL in Docker (databases haru and haru_test)
pnpm db:migrate && pnpm db:seed    # tables and sample data
pnpm admin:create                  # your admin login, to see the admin side
```

Every day:

```bash
pnpm web:dev                       # public site at http://127.0.0.1:4321
pnpm dev                           # admin at http://localhost:3000 (when you work on it)
```

Before every push:

```bash
pnpm verify                        # must pass
pnpm test:e2e:web                  # when you changed pages
```

**Pushing to `master` deploys live**, to the real site that customers see. So:

- push only work that passes `pnpm verify`, in small commits with clear messages;
- unfinished pages can exist, but don't link to them from the live pages until they're ready;
- if a deploy breaks something, fix it or revert the commit (`git revert <commit>`) and
  push. Check the GitHub **Actions** tab after each push.

All commands are listed in the root `CLAUDE.md`.

## 14. Working with Claude Code in this repo

- `CLAUDE.md` (root), `apps/web/CLAUDE.md` and `apps/admin/CLAUDE.md` tell Claude Code the rules
  in this document. It reads them automatically. Keep them up to date when a decision changes.
- **Next.js 16.4 differs from older versions** that Claude may remember. The current docs ship
  inside the project at `node_modules/next/dist/docs/`; ask Claude to read the relevant page
  before using a Next.js API (`apps/web/AGENTS.md` says the same).
- Agents in `.claude/agents/` (architect, backend-engineer, frontend-engineer, qa-engineer,
  security-reviewer) and skills in `.claude/skills/` (`/verify`, `/ui-ux-engineer`) are set
  up for both apps. Use the `architect` agent to review a design (for example the orders and
  payments tables) before building it, and `security-reviewer` before taking real payments.
- Ask Claude to explain anything you don't understand, and to show you the tests it ran. Don't
  accept "it works" without seeing `pnpm verify` pass.
