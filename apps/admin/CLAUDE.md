# HARU Admin (`apps/admin`): Instructions

The private admin at https://admin.harucookies.com: ingredient inventory, recipes, scaled recipe calculations, baking sessions and production costing. Built and verified October 2026 (v1), live since 2026-10-19. The repo-wide rules are in the root `CLAUDE.md`; this file adds the admin's own.

**Source of truth:** `docs/ARCHITECTURE.md`. Business requirements §0 (never contradict them; ask the owner), formulas §4, data model §5, transactions §6, UI §7, testing §8, security §9, decisions §10.

Order management screens for the public site's orders belong here too, as a new `orders` feature (`docs/STRUCTURE_AND_STACK.md` §7). Adding them must not change how the existing features behave.

## Non-negotiable business rules

Exact formulas are in ARCHITECTURE §4. Summary:

- Currency is **LKR**, shown as `Rs. 1,234.50`. Money, quantities and factors use `Decimal` (`@haru/domain/decimal`), never JavaScript `number`.
- Ingredient base units are `g`, `ml` and `piece`. All stock and recipe quantities are stored in the base unit. Each ingredient has `grams_per_unit` (g = 1, ml default 1, piece required, e.g. egg 50) used for dough weight.
- Ingredients have **saved purchase options** (pack sizes in the base unit, each with a latest known price). Every purchase keeps its own pack size and price paid. A price change must be confirmed before the option's latest price is updated.
- Stock is valued by **weighted-average cost** (WAC). Purchases and incoming adjustments change WAC. Consumption, waste and outgoing adjustments use the current WAC and do not change it. Stock never goes negative.
- Every stock change writes a row to the append-only `stock_movements` ledger in the same DB transaction, through `src/features/inventory/service.ts` only. Never update `ingredients.stock_qty` any other way.
- Cookie types (`recipes`) have **versioned recipes**. Every recipe save creates a new immutable version. Versions are never updated or deleted, only archived.
- Estimated dough weight = Σ qty × grams_per_unit. The base dough weight is the measured weight if recorded, otherwise the estimate.
- Scaling: `scaled_qty = qty × (cookies × weight per cookie) / base dough weight` (multiply before dividing).
- Countable (`piece`) ingredients **display fractional** scaled quantities (1.4 eggs) but are **costed and deducted at the rounded-up whole count** (2 eggs), per session item. Round to 6 dp before `ceil`.
- Oven rate is **Rs. 150/hour**, stored as a setting and snapshotted on each session. Oven cost = hours × rate, allocated across a session's cookie types **in proportion to raw dough weight** (largest-remainder rounding so the shares add up exactly). A single type takes all of it.
- `cookies_produced = saleable + waste`. Cost per cookie = total production cost ÷ **cookies produced**. Cost per saleable cookie is shown for information only.
- The calculator **never** changes stock. Calculations can be temporary or saved (saved ones keep a snapshot).
- Stock is deducted **only when a baking session is confirmed**, in one transaction, with checks for sufficient stock (all shortages reported) and **idempotent** protection against double confirmation (conditional status update + unique ledger keys). Draft and cancelled sessions consume nothing. Confirmed sessions are corrected only through auditable reversal, never by editing or deleting.
- Ingredient, oven and future cost components (packaging, labels, delivery, fees) are stored as **separate `cost_snapshots` components**, with `ESTIMATED` and `ACTUAL` kinds.

## Architecture and security

- `actions.ts`: **always** `requireAdmin()` (`src/lib/auth/guard.ts`) → Zod `safeParse` → service → `ActionResult`. No business logic.
- Authorization is checked **on the server in every action, route handler and data-loading page** with `requireAdmin()`. `src/proxy.ts` redirects are a convenience, not security. The only public route is `POST /api/auth/sign-in/email`. Never call `requireAdmin()` inside `"use cache"`.
- Public sign-up is disabled. Admins are created with `pnpm admin:create`.
- Shared helpers come from `@haru/domain` (decimal, money, action-result, domain-error); admin-only ones are in `src/lib/` (units, dates, env, auth). Feature dependencies follow ARCHITECTURE §3.3.
- Cookie images live in `IMAGE_STORAGE_DIR` (relative to the repo root, `src/lib/repo-root.ts`), served only through the signed-in route `/api/cookie-types/[id]/image`. The public site reads the same folder read-only.

## UI and brand rules

- The logo is `public/brand/logo.png` (the badge), the cookie mark `public/brand/logo-mark.png` for small places, and the stacked logo `public/brand/logo-full.png` where the name should be read (login, 404, loading splash), plus its cream-disc version for dark surfaces (ARCH §7.1). Use it wherever it fits: login, sidebar and mobile top bar, favicon and app icons, printable recipe sheets, 404 and empty states, the loading splash. Always render it through `<BrandLogo>` with `alt="HARU Cookies"` (or `decorative` when the name is printed next to it). Never stretch, crop, recolour or filter it.
- Colours only from the tokens in ARCH §7.2 (`src/app/globals.css`):
  - Chocolate and rose, like the logo. Primary actions use `primary` (logo chocolate #753418, white text 9.29:1). Rose marks what is selected or clickable: links and the selected nav item use `primary-strong` (#9A2E52), the focus ring uses `ring` (#B03A62). Panels use the oat `muted`/`secondary`; the selected nav item uses the blush `accent`. The raw logo rose #E76B8D (`brand`) is decoration only (hearts, flourishes, chart series): it fails as a background for white text and as text or a focus ring on cream (2.87:1).
  - Pink text on pink surfaces uses `primary-strong`.
  - Destructive actions use the `destructive` red (#B42318), always with a text label and icon.
- Fonts: Fredoka (headings), Nunito (body). Numbers use `tabular-nums` and are right-aligned in tables.
- Wide tables become stacked cards on mobile (`ResponsiveTable`), or scroll inside their own container with a visible affordance.

## Tests

Unit tests beside the code and in `tests/unit/`, `tests/helpers/`; integration tests in `tests/integration/` (the `haru_test` database; DB guards wherever stock or money is written); e2e in `tests/e2e/`. Domain maths is test-first with the golden examples in ARCH §8.2 (`tests/helpers/golden.ts`). Coverage ≥ 95 % on `src/lib/**` and `*.calc.ts`.
