# HARU Admin: Architecture

> Status: **v1 is built and live** at https://admin.harucookies.com (owner-approved 2026-10-18, released 2026-10-19).
> This document is the source of truth for the **admin app** (`apps/admin`): its business rules (§0), formulas (§4), data model (§5), UI (§7), tests (§8), security (§9) and decisions (§10). The repo layout and the stack shared with the public site (`apps/web`) are in [`STRUCTURE_AND_STACK.md`](STRUCTURE_AND_STACK.md). If a change to the admin seems to need a change to §0, ask the owner first.

## Contents

0. [Business requirements](#0-business-requirements)
1. [Overview and principles](#1-overview-and-principles)
2. [Technology stack](#2-technology-stack)
3. [Module boundaries and folder layout](#3-module-boundaries-and-folder-layout)
4. [Domain rules and exact formulas](#4-domain-rules-and-exact-formulas)
5. [Data model](#5-data-model)
6. [Transactions, idempotency and corrections](#6-transactions-idempotency-and-corrections)
7. [UI, brand and responsive design](#7-ui-brand-and-responsive-design)
8. [Testing strategy](#8-testing-strategy)
9. [Security](#9-security)
10. [Decision log](#10-decision-log)
11. [Open questions and risks](#11-open-questions-and-risks)

---

## 0. Business requirements

The owner's requirements for the admin, confirmed in October 2026. They were first written in `HARU_Admin_System_Plan.md`, retired on 2026-12-06 (D-63); older decision log entries call them "the plan" and cite its sections. The rest of this document says how each one is built.

### 0.1 Scope

A private, responsive web app to manage raw ingredient inventory and purchase prices, cookie types and their standard recipes, custom recipe calculations for any cookie size and count, baking sessions with production quantities and oven costs, estimated and actual cost per cookie, and historical records and reports. Customer ordering, payments, packaging and monthly finance were left out of v1, with a database that can take them later. The public site (`apps/web`) is where ordering is being built; the admin gets the matching order screens (see `STRUCTURE_AND_STACK.md`).

### 0.2 What each part does

- **Dashboard**: ingredient count and low-stock alerts, estimated stock value, baking sessions and cookies produced, recent sessions, estimated cost per cookie by type, and quick actions (add stock, calculate a recipe, record a baking session).
- **Ingredients**: name, category, base unit (g, ml or piece), current stock, low-stock threshold, optional supplier and notes. Each ingredient has several **saved purchase options** (pack sizes such as 200 g, 500 g, 1 kg), each with its latest known price. The ingredient is separate from the packs it is bought in.
- **Purchases**: pick a saved pack size (or add one), enter the number of packs and the price per pack, and confirm whether the price changed. Stock goes up in the base unit, and every purchase keeps its own pack size and price paid. Stock is valued at **weighted-average cost**. Purchases, baking consumption, waste and manual adjustments all go to an auditable stock movement ledger.
- **Cookie types and recipes**: name, description and optional image; a standard recipe with versions; ingredient quantities; an estimated dough weight (the sum of the ingredients), a field for the measured dough weight (the estimate is used when it is skipped); expected yield and standard raw cookie weight; estimated recipe cost, cost per gram and cost per cookie. Eggs and other countable ingredients are whole pieces in a recipe. A recipe change creates a new version, never overwriting one that history uses.
- **Calculator**: one cookie type per calculation; enter the number of cookies and the raw dough weight per cookie. It shows the total dough, every scaled ingredient, the estimated cost per cookie and in total, stock warnings and a printable recipe sheet. Example: a recipe makes 600 g of dough; 12 cookies of 70 g need 840 g, so every ingredient scales by 840 / 600 = 1.4. Countable ingredients show fractions (1.4 eggs) but are costed at the rounded-up count (2 eggs). The calculator **never changes stock**. Calculations can be temporary or saved.
- **Baking sessions**: a date, several cookie types (type and recipe version, raw dough weight per cookie, cookies produced, saleable and waste), total oven time, optional temperature, preheat time and notes, and the ingredient, oven, total and per-cookie costs. **Confirming** a session works out the consumption from the recipe versions, checks stock, deducts it, records the cookies and saves the costs, and it can never deduct twice. Drafts and cancelled sessions use no stock. Confirmed sessions are corrected only through an auditable reversal.
- **Costing and reports**: estimated vs actual cost; ingredient cost per recipe; cost per cookie by type and weight; cost and oven cost per session and per cookie; consumption and remaining stock; production and waste; historical costs and price changes. Ingredient, oven and future costs (packaging, stickers, sealing, delivery, payment fees) are stored as separate components.

### 0.3 Confirmed business rules

- Currency: Sri Lankan rupees (LKR, shown as `Rs. 1,234.50`).
- Ingredient stock costing: weighted-average cost.
- Purchases: choose a saved pack size and the number of packs; add a pack size when needed.
- Dough weight: an estimate from the ingredients, plus a measured weight; the estimate is used when no measurement is recorded.
- Eggs: stock in whole pieces; fractional quantities shown when scaling, rounded up for cost (and for deduction, D-01).
- Oven rate: Rs. 150 per hour (a setting). Oven cost across the cookie types of one session is split by each type's share of raw dough weight; a single type takes all of it.
- Yield costing: total production cost ÷ cookies produced (saleable + waste); waste is recorded separately.
- Stock is deducted only when a baking session is confirmed.
- Calculations can be temporary or saved.

### 0.4 Quality requirements

- Works on phones, tablets, laptops and large desktops (360, 768, 1280 and 1920 px) without sideways scrolling, clipped controls or unreadable text; WCAG 2.2 AA.
- Secure admin sign-in and server-side authorization; every cost, stock change and calculation validated on the server; transactions for purchases and baking confirmations; recipe versions and cost snapshots; an audit trail for stock movements and corrections; automated tests for costing, scaling, deductions and double submissions; backups and a tested restore.

## 1. Overview and principles

HARU Admin is a private, responsive web app for one small home bakery. A handful of named admins use it from phones and laptops to:

- keep ingredient stock and its value accurate (weighted-average cost),
- maintain versioned cookie recipes,
- scale a recipe for any cookie count and size without touching stock,
- record baking sessions that deduct stock once, transactionally, and
- see estimated and actual cost per cookie.

Principles, in priority order:

1. **Correct money and stock.** Decimal maths only, one ledger for every stock change, every multi-row write in one DB transaction, history is never mutated.
2. **Simple and readable.** Feature folders with a few fixed layers. No generic repositories, DI containers, event buses or base classes.
3. **Server is the authority.** The server checks auth, validates every input and recomputes every cost. The client only previews.
4. **Usable on a phone.** Every core workflow works at 360 px with no horizontal page scroll and meets WCAG 2.2 AA.
5. **Verified automatically.** Pure domain maths is unit tested test-first with golden examples. DB behaviour is integration tested against real Postgres. Key flows are e2e tested at four viewport widths with axe.

## 2. Technology stack

| Concern | Choice | Notes |
|---|---|---|
| Framework | **Next.js (App Router), latest stable at scaffold time** | Server Components by default, Server Actions for mutations. In Next 16+ `middleware.ts` is called `proxy.ts`. It is used for redirects only, never for authorization (§9). |
| Language | **TypeScript `strict`** | Also `noUncheckedIndexedAccess` and `noImplicitOverride`. No `any` without an explaining comment. |
| Database | **PostgreSQL 16+** | Local via Docker Compose. Separate `haru_test` DB for integration tests. |
| ORM | **Prisma** | Typed client, migrations, `Decimal` (decimal.js) for `NUMERIC` columns. |
| Auth | **Better Auth** (email + password, Prisma adapter) | Sign-up disabled. Admins are created by a CLI script. DB sessions, httpOnly cookies, built-in sign-in rate limiting. See §10 D-07. |
| Styling | **Tailwind CSS v4** + **shadcn/ui** | Tokens as CSS variables (§7). shadcn components are copied into `src/components/ui` and owned by us. |
| Forms | **React Hook Form** + **Zod** (`@hookform/resolvers`) | The same Zod schema runs on the client (UX) and the server (authority). |
| Decimal maths | **decimal.js** via `Prisma.Decimal` | One shared `Decimal` config (§4.1). |
| Dates | `date-fns` + `@date-fns/tz` | Business timezone `Asia/Colombo`. Store `timestamptz`. Baking date is a `date`. |
| Unit / integration tests | **Vitest** | `unit` project (no DB) and `integration` project (real Postgres). |
| E2E | **Playwright** + **@axe-core/playwright** | Viewports 360 / 768 / 1280 / 1920. |
| Package manager | **pnpm** | Lockfile committed. Node version pinned via `.nvmrc` + `engines`. |
| Lint / format | ESLint (Next config + `typescript-eslint` strict) + Prettier (`prettier-plugin-tailwindcss`) | |

Nothing in the requested stack needed to change. The only addition is the auth library, because the requirements say "secure admin login" without naming one. Since D-61 the repo is a pnpm workspace: shared versions live once in the catalog in `pnpm-workspace.yaml`, the schema and Prisma client in `packages/db` and the Decimal/money helpers in `packages/domain` (`STRUCTURE_AND_STACK.md`).

## 3. Module boundaries and folder layout

### 3.1 Folder layout

Paths below are inside `apps/admin/`, except the database (`packages/db/prisma/`: `schema.prisma`, `migrations/`) and the shared helpers (`packages/domain/src/`: `decimal.ts`, `money.ts`, `action-result.ts`, `domain-error.ts`, imported as `@haru/domain/<file>`). The whole-repo layout is in `STRUCTURE_AND_STACK.md`.

```
public/brand/                 logo.png, logo-mark.png, logo-full.png, logo-full-circle.png + generated sizes (§7.1)
scripts/
  seed.ts                     dev-only sample data (pnpm db:seed)
  create-admin.ts             interactive CLI: create/reset an admin user
  generate-icons.ts           builds favicon / app icons from logo.png
src/
  app/
    (auth)/login/page.tsx
    (admin)/layout.tsx        app shell; calls requireAdmin()
    (admin)/page.tsx          dashboard
    (admin)/inventory/...     ingredients, purchases, movements
    (admin)/recipes/...       cookie types + versions
    (admin)/calculator/...    calculator + saved calculations + print sheet
    (admin)/baking/...        sessions
    (admin)/reports/...
    (admin)/settings/...
    api/auth/[...all]/route.ts   Better Auth handler (forwards POST sign-in/email only)
  proxy.ts                       signed-out → /login?next=… redirect (UX only)
    not-found.tsx  loading.tsx  icon/apple-icon files
  features/
    auth/          settings/      inventory/     recipes/
    calculator/    baking/        reports/       dashboard/
      <feature>/
        *.calc.ts       pure domain functions (+ *.calc.test.ts beside them)
        schemas.ts      Zod schemas shared by client and server
        queries.ts      reads, import "server-only"
        service.ts      writes + transactions, import "server-only"
        actions.ts      "use server"; thin Server Actions
        components/     UI for this feature only
  components/
    ui/               shadcn primitives
    brand/BrandLogo.tsx
    layout/           AppShell, Sidebar, MobileNav, PageHeader
    data/             ResponsiveTable, Money, Quantity, EmptyState
  lib/
    db.ts             PrismaClient singleton (server-only), made with @haru/db's createPrismaClient
    units.ts          base units, kg→g / L→ml input conversion, display formatting
    auth/auth.ts      Better Auth instance (the only lib/auth file that may use Prisma)
    auth/guard.ts     requireAdmin(), getAdmin(), endCurrentSession()
    env.ts            Zod-validated process.env
    repo-root.ts      finds the repo root (relative IMAGE_STORAGE_DIR is from there)
tests/
  integration/      Vitest specs against haru_test DB
  e2e/              Playwright specs + fixtures
  helpers/          factories, db reset, golden data
```

### 3.2 Layers inside a feature

| Layer | May import | Must not |
|---|---|---|
| `*.calc.ts` | `@haru/domain/decimal`, `@haru/domain/money`, `lib/units`, other features' `*.calc.ts` | Prisma, React, `server-only`, I/O, `Date.now()` (pass time in) |
| `schemas.ts` | `zod`, `lib/*` pure helpers | Prisma, React |
| `queries.ts` / `service.ts` | `lib/db`, own `*.calc.ts`, other features' `queries.ts`/`service.ts`/`*.calc.ts` | React, other features' components |
| `actions.ts` | `lib/auth/guard`, own `schemas.ts`, own `service.ts` | Prisma directly, business maths |
| `components/` | `components/*`, own `schemas.ts`, types, `@haru/domain/money`/`lib/units` formatting, own `actions.ts`. For **live previews only**, own `*.calc.ts`, whose result is never sent to the server as truth | Prisma, `queries.ts`/`service.ts` in client components |

Every Server Action has the same shape:

```ts
"use server";
export async function recordPurchase(input: unknown): Promise<ActionResult<{ purchaseId: string }>> {
  const admin = await requireAdmin();                 // 1. authz (throws/redirects)
  const parsed = recordPurchaseSchema.safeParse(input);  // 2. validate
  if (!parsed.success) return fieldErrors(parsed.error);
  return inventoryService.recordPurchase(parsed.data, admin.id); // 3. service does the work, returns ActionResult
}
```

`ActionResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string; fieldErrors?: Record<string, string[]> }`. Expected business failures (insufficient stock, already confirmed) are returned results, not thrown errors. Unexpected errors are logged without request bodies and shown generically.

Decimals cross the server→client boundary as **strings** (`Decimal.toFixed()`), never as `number`.

### 3.3 Features and allowed dependencies

| Feature | Responsibility | May depend on |
|---|---|---|
| `auth` | login/logout, `requireAdmin`, admin CLI | — |
| `settings` | oven rate and other key/value settings | auth |
| `inventory` | ingredients, purchase options, purchases, stock ledger, WAC, adjustments, waste | auth |
| `recipes` | cookie types, recipe versions, dough estimate, recipe cost | inventory (read unit costs) |
| `calculator` | scaling, temporary + saved calculations, print sheet | recipes, inventory, settings (read) |
| `baking` | sessions, oven allocation, confirmation, reversal | recipes, inventory (**`inventory/service.consumeStock`, `reverseMovements`** for writes), settings |
| `reports` | read-only aggregates | all (read-only `queries.ts`) |
| `dashboard` | summary cards, quick actions | reports, inventory, baking (read-only) |

No cycles. Only `inventory/service.ts` writes `stock_movements` and `ingredients.stock_qty / avg_unit_cost`. Baking calls it inside the caller's transaction (functions take a `tx: Prisma.TransactionClient`).

## 4. Domain rules and exact formulas

All functions in this section live in `*.calc.ts` files and are pure.

### 4.1 Numbers, precision and rounding

- **Never use JS `number`** for money, quantities, factors or rates. Use `Decimal` everywhere. `number` is allowed only for integer counts (cookies, packs, minutes) and is converted to `Decimal` before any maths.
- Configuration: `@haru/domain/decimal` (`packages/domain/src/decimal.ts`) exports a decimal.js clone with `{ precision: 40, rounding: ROUND_HALF_UP }` (a clone, so Prisma's own Decimal is untouched). Prisma Decimals are converted to it through strings in `queries.ts`/`service.ts` (D-32).
- Storage precision (Postgres `NUMERIC`):

| Kind | Column type | Example |
|---|---|---|
| Money amounts (totals, prices, costs) | `Decimal(14,4)` | `1234.5000` |
| Unit cost per base unit (Rs/g, Rs/ml, Rs/piece) and WAC | `Decimal(18,8)` | `2.13333333` |
| Quantities in base unit (stock, recipe, consumption) | `Decimal(14,4)` | `1500.0000` g |
| Scale factor | `Decimal(18,10)` | `1.4000000000` |
| Grams per unit | `Decimal(10,4)` | `50.0000` g/piece |
| Rates (oven Rs/hour) | `Decimal(14,4)` | `150.0000` |

- Intermediate maths is **not rounded**. Round **once**, when persisting, to the column scale (ROUND_HALF_UP), and again for **display only**.
- Display: money `Rs. 1,234.50` (2 dp, `en-LK` grouping, prefix `Rs.`). Quantities: g/ml to 1 dp (shown as kg/L when ≥ 1000 in summary views, raw base unit in editing views), pieces to 2 dp. Factors to 4 dp. Always `tabular-nums`.
- Single formatting entry points: `formatLKR(d)`, `formatQty(d, unit)`, `formatFactor(d)`, and `formatUnitCost(d, unit)` for costs per base unit, shown per kg / L / piece because Rs per gram rounds most ingredients to Rs. 0.00 (D-33). Components never call `toFixed` directly.

### 4.2 Units and dough weight

- Base units: `G`, `ML`, `PIECE`. All stock, purchase-option sizes, recipe quantities and consumption are stored in the base unit.
- Input conveniences such as kg→g ×1000 and L→ml ×1000 are converted in `lib/units.ts` before validation. Only base units are persisted.
- `ingredients.grams_per_unit` (D-02) turns any quantity into dough weight:
  - `G`: always `1` (not editable).
  - `ML`: required, default `1` (e.g. milk `1.03`, vanilla `1`).
  - `PIECE`: required, no default (e.g. egg `50`).
- `doughGrams(qty, ingredient) = qty × grams_per_unit`.

### 4.3 Purchases and weighted-average cost (WAC)

Per ingredient we keep `stock_qty` (base unit) and `avg_unit_cost` (Rs per base unit, nullable until the first priced stock arrives).

A purchase of `packs` × a pack of `pack_size` base units at `price_per_pack`:

```
purchase_qty   = packs × pack_size
purchase_total = packs × price_per_pack
unit_cost      = purchase_total / purchase_qty

if stock_qty == 0 or avg_unit_cost is null:
    new_avg = unit_cost
else:
    new_avg = (stock_qty × avg_unit_cost + purchase_total) / (stock_qty + purchase_qty)
new_stock = stock_qty + purchase_qty
```

- The purchase row stores its own `pack_size`, `packs`, `price_per_pack`, `total_cost` and a link to the purchase option, if one was used. History never depends on the option's later values.
- If the admin used a **new pack size** they may tick "save as purchase option" (default on).
- If the price differs from the option's `latest_price`, the UI shows the old and new prices and asks the admin to confirm "price changed". On save, `purchase_options.latest_price` and `latest_price_at` are updated. Every purchase is the price history (no separate price table).

### 4.4 Outgoing movements (consumption, waste, negative adjustment)

```
cost       = qty × avg_unit_cost      (rounded to 4 dp when stored)
new_stock  = stock_qty − qty          (must be ≥ 0, otherwise rejected)
avg_unit_cost unchanged
```

If `avg_unit_cost` is null (stock arrived with no price), outgoing movements are rejected with `NO_COST_BASIS`. In practice this cannot happen because every incoming movement requires a cost.

When stock reaches exactly 0, `avg_unit_cost` is **kept** (last known WAC) for estimates. The next purchase replaces it (rule above).

### 4.5 Incoming non-purchase movements

- **Positive manual adjustment** (e.g. a stock count found extra): the admin enters qty and unit cost (default = current WAC, else latest option price per unit). It is applied with the WAC formula exactly like a purchase.
- **Reversal of an outgoing movement** (§6.3): it returns `qty` at the **original movement's unit cost** and is applied with the WAC formula. If WAC has not moved since, it is unchanged.
- **Opening stock** for a newly created ingredient is entered as an adjustment with a unit cost. It is never a bare edit of `stock_qty`.

### 4.6 Estimate unit cost (for recipes and calculator)

Estimates need a price even when stock is empty:

```
estimateUnitCost(ingredient) =
    avg_unit_cost                         if not null
    else min over purchase options of (latest_price / pack_size)   if any option has a price
    else null  → line marked "no price", totals flagged incomplete
```

The source (`WAC` | `LATEST_PRICE` | `NONE`) is returned with the value and shown in the UI.

### 4.7 Recipes

A cookie type (`recipes` row) has many immutable `recipe_versions`. A version has lines (`recipe_ingredients`) with `qty` in the ingredient's base unit. `PIECE` quantities in the **standard** recipe must be whole numbers (validated).

```
estimated_dough_g = Σ line.qty × ingredient.grams_per_unit
base_dough_g      = measured_dough_g ?? estimated_dough_g        (version.use_measured decides; see below)
recipe_cost       = Σ line.qty × estimateUnitCost(ingredient)
cost_per_gram     = recipe_cost / base_dough_g
cost_per_cookie   = cost_per_gram × standard_cookie_weight_g
suggested_yield   = floor(base_dough_g / standard_cookie_weight_g)   (pre-fills expected_yield; admin may override)
```

- `measured_dough_g` is optional. If it is null, the estimate is used and the UI says "using estimated weight". This covers the plan's "option to use estimated weight". There is no separate flag: `base_dough_g = measured_dough_g if present else estimated_dough_g`. `estimated_dough_g` is persisted on the version as a snapshot.
- Saving any change to lines, measured weight, standard weight or yield **creates a new version** (`version_number + 1`) and points `recipes.current_version_id` to it. Name, description and image belong to the cookie type and are not versioned.
- Versions are never updated or deleted. A version can be **archived** to hide it from pickers, unless it is the current version.

### 4.8 Scaling (calculator and baking)

Inputs: a recipe version, `cookies` (integer ≥ 1) and `cookie_weight_g` (> 0).

```
total_dough_g = cookies × cookie_weight_g
for each line:
    scaled_qty = line.qty × total_dough_g / base_dough_g      ← multiply BEFORE dividing
    if unit == PIECE:
        display_qty = scaled_qty                               (e.g. 1.4 eggs)
        cost_qty    = ceil( round(scaled_qty, 6) )             (e.g. 2 eggs)
    else:
        display_qty = cost_qty = scaled_qty
    line_cost = cost_qty × unit_cost
factor             = total_dough_g / base_dough_g               (displayed; not used to compute lines)
ingredient_cost    = Σ line_cost
cost_per_cookie    = ingredient_cost / cookies
```

- Multiplying before dividing, then rounding to 6 dp before `ceil`, makes sure an exact integer such as 2 eggs never becomes 3 because of a tail like `2.0000000001`. This is a golden test (§8.2, G-06).
- **Calculator** uses `estimateUnitCost`. **Baking confirmation** uses the live `avg_unit_cost` at confirmation (§4.9).
- **Stock warning** (calculator and draft session): for each ingredient, `required = Σ cost_qty` across lines and items, compared with `stock_qty`. It shows "short by X". It never blocks the calculator.

### 4.9 Baking sessions and oven allocation

A session has items (one per cookie type + version). Per item the admin enters `cookie_weight_g`, `cookies_produced` and `waste_count`.

```
saleable_count = cookies_produced − waste_count       (0 ≤ waste_count ≤ cookies_produced)
item_dough_g   = cookies_produced × cookie_weight_g
consumption    = scaled lines (§4.8) using cookies_produced; PIECE lines deducted at cost_qty (whole, D-01)
```

Rounding up per item is deliberate: each cookie type is a separate dough, and eggs aren't shared between doughs.

**Oven cost** (session level):

```
oven_hours = oven_minutes / 60
oven_cost  = oven_hours × oven_rate_snapshot          (oven_rate_snapshot copied from settings when the session is created; default 150.0000)
```

**Allocation** in proportion to raw dough weight:

```
total_dough_g = Σ item_dough_g
item_oven_cost_i = oven_cost × item_dough_g_i / total_dough_g     (computed exactly)
```

Items are rounded to 4 dp with the **largest-remainder method**: floor each share to 4 dp, then give the leftover 0.0001 units one by one to the items with the largest discarded remainders. Ties go to the item listed first (lowest `sort_order`). The shares then add up exactly to `oven_cost` (rounded to 4 dp). With a single item, that item receives all of `oven_cost` (falls out of the formula).

**Costs at confirmation** (persisted, and also written as `cost_snapshots` components):

```
item_ingredient_cost = Σ ledger value of its consumption movements   (each = deducted qty (4 dp) × WAC, rounded to 4 dp; D-46)
item_total_cost      = item_ingredient_cost + item_oven_cost
item_cost_per_cookie = item_total_cost / cookies_produced            (plan §13: divide by cookies produced)
item_cost_per_saleable = item_total_cost / saleable_count            (informational; null if saleable_count = 0)

session_ingredient_cost = Σ item_ingredient_cost
session_total_cost      = session_ingredient_cost + oven_cost
session_cost_per_cookie = session_total_cost / Σ cookies_produced
```

Oven minutes must be ≥ 0. Zero is allowed (e.g. a no-bake trial) and gives an oven cost of 0.

### 4.10 Estimated vs actual cost

- **Estimated** cost is what the plan expects before baking. It is computed with `estimateUnitCost` at the time the draft session (or saved calculation) was last saved. It is stored as `cost_snapshots` with `kind = ESTIMATED`.
- **Actual** cost is computed at confirmation from the real `avg_unit_cost` values used for deduction, plus the allocated oven cost. It is stored with `kind = ACTUAL`.
- Reports compare them per session item and per cookie type over time. The difference comes from price changes between drafting and confirming, rounding eggs up, and the oven cost (not in calculator estimates unless an expected oven time is entered).
- The calculator can optionally take an **expected oven time** to include an estimated oven share (one type ⇒ full cost). It is optional, off by default.

### 4.11 Cost components

Every cost amount stored for a session item or saved calculation is a `cost_snapshots` row with a `component`:
`INGREDIENT`, `OVEN`, and reserved-for-later `PACKAGING`, `LABEL`, `SEALING`, `DELIVERY`, `PAYMENT_FEE`, `OTHER`. v1 writes only `INGREDIENT` and `OVEN`. Totals are sums of components, so future costs slot in without schema changes.

## 5. Data model

Prisma models use PascalCase. Tables use snake_case via `@@map`, matching the plan's names. IDs are `String @id @default(uuid(7))` (time-ordered UUIDs; fall back to `cuid()` if the scaffolded Prisma version lacks `uuid(7)` and record it in §10). Every table has `created_at`. Mutable tables have `updated_at`. Business writes record `created_by_id → users.id`.

### 5.1 Entity overview

```
users ─┬─< auth_sessions / auth_accounts / auth_verifications   (Better Auth tables)
       └─ (created_by on most business rows)

settings (key, value, updated_by)                          oven_rate_lkr_per_hour = 150.0000

ingredients ─┬─< purchase_options
             ├─< ingredient_purchases >── purchase_options (nullable)
             ├─< stock_movements
             └─< recipe_ingredients

recipes (cookie types) ─< recipe_versions ─< recipe_ingredients
recipes.current_version_id ──> recipe_versions

recipe_versions ─< recipe_calculations (+ calculation lines as JSON snapshot)

baking_sessions ─< baking_session_items >── recipe_versions
baking_session_items ─< baking_consumption >── ingredients
baking_consumption ── stock_movements (1:1 via movement_id)

cost_snapshots >── baking_sessions | baking_session_items | recipe_calculations
```

### 5.2 Tables

Only the important columns are listed. `id`, `created_at` and `updated_at` are implied.

**users**: `name`, `email` (unique, citext/lower-cased), `email_verified`, `image?`, `role` (`ADMIN`, the only value in v1), `disabled_at?`. Plus Better Auth's `auth_sessions`, `auth_accounts` (holds password hash) and `auth_verifications`.

**settings**: `key` (PK), `value` (text, parsed by Zod per key), `updated_by_id`. Seeded with `oven_rate_lkr_per_hour = 150.0000`.

**ingredients**
- `name` (unique, case-insensitive), `category` (enum, initially `FLOUR_GRAIN | DAIRY_FAT | SUGAR_SWEETENER | CHOCOLATE | EGG | FLAVOURING | LEAVENING | NUT_FRUIT | OTHER`, editable later), `base_unit` (`G|ML|PIECE`, **immutable once any movement exists**), `grams_per_unit Decimal(10,4)`
- `stock_qty Decimal(14,4) ≥ 0` (CHECK), `avg_unit_cost Decimal(18,8)?`, `low_stock_threshold Decimal(14,4)`
- `supplier?`, `notes?`, `archived_at?`
- Ingredients are archived, never deleted, once referenced.

**purchase_options**
- `ingredient_id`, `label?` (e.g. "Anchor 1 kg"), `pack_size Decimal(14,4) > 0` (base unit), `latest_price Decimal(14,4)?`, `latest_price_at?`, `archived_at?`
- Unique `(ingredient_id, pack_size, label)`.

**ingredient_purchases**
- `ingredient_id`, `purchase_option_id?`, `purchased_on date`, `pack_size`, `pack_label` (as bought), `packs int ≥ 1`, `price_per_pack Decimal(14,4)`, `total_cost Decimal(14,4)`, `base_qty Decimal(14,4)`, `price_changed bool`, `supplier?`, `notes?`, `created_by_id`, `idempotency_key` (unique, sent by the form to stop double submission).

**stock_movements** (append-only ledger)
- `ingredient_id`, `type` (`PURCHASE | BAKING_CONSUMPTION | WASTE | ADJUSTMENT_IN | ADJUSTMENT_OUT | OPENING | REVERSAL`)
- `qty_delta Decimal(14,4)` (signed), `unit_cost Decimal(18,8)`, `value_delta Decimal(14,4)` (signed)
- `stock_after Decimal(14,4)`, `avg_unit_cost_after Decimal(18,8)`. These snapshots make the ledger auditable and easy to replay.
- `source_type` (`PURCHASE | BAKING_SESSION | MANUAL`), `source_id?`, `reverses_movement_id?` (unique, so a movement can be reversed at most once), `reason?`, `created_by_id`, `occurred_at`
- `idempotency_key` **unique**. Baking uses `bake:{sessionId}:{itemId}:{ingredientId}`.
- No UPDATE or DELETE. Enforced in code, and by a DB trigger that rejects UPDATE/DELETE (added in the M4 migration).

**recipes** (cookie types)
- `name` (unique regardless of case through `name_key`, as ingredients, D-31), `description?`, `image_path?` (reserved; upload is a later milestone), `current_version_id?` (FK, set after the first version; a trigger checks it is an unarchived version of the same recipe), `archived_at?`, `created_by_id`

**recipe_versions** (immutable)
- `recipe_id`, `version_number` (unique per recipe), `standard_cookie_weight_g Decimal(14,4)`, `expected_yield int`, `estimated_dough_g Decimal(14,4)`, `measured_dough_g Decimal(14,4)?`, `notes?`, `archived_at?`, `idempotency_key` **unique** (D-38), `created_by_id`
- `created_at`, no `updated_at`. Only `archived_at` may change, and never on the current version (trigger, D-37).

**recipe_ingredients**
- `recipe_version_id`, `ingredient_id`, `qty Decimal(14,4) > 0` (whole for `PIECE`, trigger), `sort_order`, `note?`. Unique `(recipe_version_id, ingredient_id)`. Append-only.

**recipe_calculations** (saved calculator results)
- `name?`, `recipe_version_id`, `cookies int`, `cookie_weight_g`, `total_dough_g`, `factor Decimal(18,10)`, `expected_oven_minutes int?`, `lines jsonb` (snapshot per line: ingredient id + name, unit, display_qty, cost_qty, unit_cost, cost_source, line_cost), `ingredient_cost`, `cost_per_cookie`, `idempotency_key` **unique**, `created_by_id`, `archived_at?`, `created_at`, no `updated_at`. Only `archived_at` may change (trigger, D-40); `total_dough_g = cookies × cookie_weight_g` (CHECK).
- The snapshot is shown as it was saved. The UI offers "recalculate with current prices" to create a new temporary calculation.

**baking_sessions**
- `baked_on date`, `status` (`DRAFT | CONFIRMED | CANCELLED | REVERSED`), `oven_minutes int ≥ 0`, `oven_rate_snapshot Decimal(14,4)`, `oven_temperature_c int?`, `preheat_minutes int?`, `notes?`
- Set at confirmation: `oven_cost`, `ingredient_cost`, `total_cost`, `total_cookies`, `cost_per_cookie`, `confirmed_at`, `confirmed_by_id`
- `cancelled_at/by`, `reversed_at/by`, `reversal_reason`, `corrected_by_session_id?` (links to the replacement session)
- `lock_version int` (optimistic concurrency on draft edits)
- Never deleted; inserted only as `DRAFT`; moves only DRAFT → CONFIRMED or CANCELLED and CONFIRMED → REVERSED; once not a draft, only the reversal fields and (once) `corrected_by_session_id` can be set (trigger, D-44). `idempotency_key` **unique** (create form). CHECKs: oven minutes 0–1440, rate > 0, each status carries exactly its own fields.

**baking_session_items**
- `baking_session_id`, `recipe_version_id`, `sort_order`, `cookie_weight_g`, `cookies_produced int ≥ 1`, `waste_count int ≥ 0` (CHECK ≤ produced), `dough_g`, `factor`
- Set at confirmation: `ingredient_cost`, `oven_cost`, `total_cost`, `cost_per_cookie`, `cost_per_saleable?`
- Unique `(baking_session_id, recipe_version_id)`. One line per cookie type version per session (D-10).
- Inserted, updated or deleted only while the session is a `DRAFT`, and never moved to another session (trigger, D-44). `dough_g = cookies_produced × cookie_weight_g` (CHECK).

**baking_consumption**
- `baking_session_item_id`, `ingredient_id`, `scaled_qty` (fractional, for the record), `deducted_qty` (whole for PIECE), `unit_cost`, `cost`, `stock_movement_id` (unique FK)
- Append-only; inserted only by the transaction that confirmed the session (`confirmed_xact`, trigger, D-46).

**cost_snapshots**
- `kind` (`ESTIMATED | ACTUAL`), `component` (§4.11), `amount Decimal(14,4)`, `per_cookie Decimal(14,4)?`
- Exactly one of `baking_session_id`, `baking_session_item_id`, `recipe_calculation_id` (CHECK constraint)
- Append-only; unique `(parent, kind, component)`; a calculation's rows are inserted only in the transaction that saved it (D-40). A session's (or its items') `ESTIMATED` rows are written only while it is a draft and are the one thing that may be deleted, so each draft save replaces them; `ACTUAL` rows only once it is confirmed (D-44)
- `captured_at`, `meta jsonb?` (e.g. oven rate, minutes)

### 5.3 Future tables (not built in v1)

`products`, `packaging_materials`, `orders`, `order_items`, `payments`, `expenses` and `monthly_financial_summaries` will reference existing rows: products → recipes, packaging materials → their own stock ledger or a generalized one, orders → products, expenses → cost components. v1 choices that keep this open:

- cost components are an enum on `cost_snapshots`, not columns,
- `stock_movements.source_type` is an extensible enum,
- cookie types (`recipes`) have stable IDs and are never deleted.

### 5.4 Indexes and constraints (minimum)

- `stock_movements (ingredient_id, occurred_at desc)`; `ingredient_purchases (ingredient_id, purchased_on desc)`; `baking_sessions (status, baked_on desc)`; `recipe_versions (recipe_id, version_number)` unique.
- CHECKs: non-negative stock, positive quantities and pack sizes, `waste_count ≤ cookies_produced`, exactly-one-parent on `cost_snapshots`. Prisma can't express CHECKs, so they are added by hand in the migration SQL (an allowed edit **before** the migration is first applied).

## 6. Transactions, idempotency and corrections

### 6.1 Writes that touch stock

All of these happen in `prisma.$transaction(async (tx) => …)` inside `inventory/service.ts`:

1. Lock the affected ingredient rows **in ascending id order** (to avoid deadlocks): ``tx.$queryRaw`SELECT id FROM ingredients WHERE id = ANY(${ids}) FOR UPDATE` `` (a parameterized tagged template; `$queryRawUnsafe` is forbidden).
2. Re-read `stock_qty` and `avg_unit_cost` under the lock and compute with the pure functions (§4.3–4.5).
3. Insert the `stock_movements` row(s) with snapshots, then update `ingredients`.
4. If any check fails (negative stock, missing cost), throw a typed `DomainError`. The transaction rolls back and the service turns it into an `ActionResult`.

### 6.2 Confirming a baking session (exactly once)

`baking/service.confirmSession(sessionId, expectedLockVersion, adminId)`:

1. In one transaction: `UPDATE baking_sessions SET status='CONFIRMED', … WHERE id=$1 AND status='DRAFT' AND lock_version=$2`. If 0 rows are updated, return `ALREADY_CONFIRMED` / `STALE` without deducting anything. This conditional update is the idempotency guard: a double click, two tabs or a retried request can only win once.
2. Load items and version lines, compute consumption (§4.8–4.9) and aggregate required quantity per ingredient.
3. Call `inventory.consumeStock(tx, lines)`. It locks the ingredients, checks **all** of them for sufficient stock, and returns every shortage at once (`INSUFFICIENT_STOCK` with a list) so the admin can fix it in one go. Nothing is written if any line is short.
4. Insert `baking_consumption`, movements (unique `idempotency_key`s as a second guard), item and session costs, and `ACTUAL` cost snapshots.
5. Commit. Integration tests cover parallel confirms (§8.3).

Draft sessions can be edited (lock_version increments) and cancelled. Cancelled sessions are kept read-only and consume nothing.

### 6.3 Correcting a confirmed session

Confirmed sessions are never edited or deleted. Correction is done in two steps:

1. **Reverse**: the admin enters a required reason. In one transaction: conditional update `CONFIRMED → REVERSED`, then for every consumption movement insert a `REVERSAL` movement (`reverses_movement_id` unique) returning the qty at its original unit cost (§4.5). Costs and snapshots are kept for history. Reports exclude reversed sessions from totals but list them.
2. **Re-record** (optional): "Duplicate as new draft" copies the items into a new DRAFT linked through `corrected_by_session_id`. The admin fixes it and confirms normally.

Purchases are corrected the same way: "reverse purchase" posts an outgoing `REVERSAL` at the purchase unit cost. It is only allowed if stock ≥ purchase qty. A WAC that later purchases blended is **not** retroactively recomputed (documented trade-off, D-09).

### 6.4 Double submission of forms

- Mutating forms disable the submit button while pending (`useFormStatus` / RHF `isSubmitting`).
- Create-type forms (purchases, adjustments, saved calculations, sessions) send a client-generated `idempotency_key` (UUID). A unique constraint makes the second insert fail, and the service then returns the existing record.

## 7. UI, brand and responsive design

### 7.1 Logo

- Four sources (D-56, D-57):
  - **Full logo** `public/brand/logo.png` (2000×2000, RGBA, round cream badge with "HARU COOKIES"; replaced 2026-11-01, D-54). Used only where it is the centrepiece and has room for the lettering.
  - **Cookie mark** `public/brand/logo-mark.png` (2000×2000, the cookie alone on transparency). Used wherever the logo is small, or "HARU Cookies" is printed beside it: at 40 px the full logo's lettering is unreadable and its artwork is a few pixels wide.
  - **Stacked logo** `public/brand/logo-full.png` (the cookie over large "HARU COOKIES" lettering, no badge, on transparency; 867×980 once trimmed, portrait). Used where the name should be read at a glance: login, 404 and the loading splash (D-57; the public site's hero logo was dropped by D-59, as its header tab carries the logo).
  - **Stacked logo on a disc** `public/brand/logo-full-circle.png` (2000×2000, the stacked logo on a cream disc). Used where the logo sits on a dark surface: the public site's footer (D-57).
- `pnpm icons` (`apps/admin/scripts/generate-icons.ts`, `sharp`; it also writes the public site's logos into `apps/web/public/`) builds every size. The mark's empty transparent margin is trimmed, then each image is fitted ("contain") into a padded square, never stretched or cropped. From the mark: `src/app/icon.png` (512), `src/app/apple-icon.png` (180, on cream), `favicon.ico` (16/32/48), the PWA manifest's `public/brand/icon-192.png` and `icon-512.png` (on cream), the in-app `public/brand/mark-256.png`, and for the public site `web/public/favicon.ico`, `web/public/icon-192.png` and `web/public/apple-touch-icon.png` (180, cream). From the stacked logo (trimmed, resized to 480 px wide at its own proportions): the in-app `public/brand/logo-full-480.png` and the public site's `web/public/brand/logo-full.webp` (480×543, no longer shown since D-59). From the disc: the site footer's `web/public/brand/logo-circle.webp` (224). From the full logo: the in-app `public/brand/logo-512.png`, the public site's `web/public/brand/logo.webp` (360), and the Gmail auto-reply's signature card as image slices in `web/public/brand/email/card-*.png` (`scripts/email-signature.ts`: the logo artwork without the empty part of the cream badge, the tagline and the contacts drawn on the cream card, so it looks the same in Gmail's dark mode; the older `email-logo.png`, `email-badge.png` and contact icons stay only for replies already sent).
- Always render it with `<BrandLogo variant="full|stacked|mark" size="sm|md|lg|xl" eager? />` (`next/image`, `alt="HARU Cookies"`; `size` sets the height (40/72/120/160 px) and the width follows the source's own aspect ratio: square for `full` and `mark`, portrait for `stacked`; `variant` defaults to `full`). It must not be stretched, cropped, recoloured, have filters applied or be placed on a busy background. When the logo sits beside the visible "HARU Cookies" wordmark, the image uses `alt=""` to avoid repeating the name to screen readers. The component handles this through a `decorative` prop.
- Where it appears:

| Place | Variant | Size |
|---|---|---|
| Login screen (centred above the sign-in card) | stacked | `xl` (160 px high), the same as the loading splash |
| 404 / not-found | stacked | `xl` (160 px high) |
| Public site header (`apps/web/src/components/Header.tsx`, the cream tab on the pink band, every page) | mark | `apps/web/public/brand/mark.webp`, one size scale per breakpoint (D-58) |
| Sidebar header (laptop/desktop), tablet rail, drawer and mobile top bar | mark | `sm` (40 px) |
| Favicon, apple-touch icon, manifest icons (admin and public site) | mark | generated |
| Printable recipe sheet header (beside "HARU Cookies") | mark | `md` (72 px) |
| Empty states | mark | `md` (72 px) |
| Loading splash (`app/loading.tsx`, `(admin)/loading.tsx`) | stacked | `xl` (160 px high), with a gentle pulse that respects `prefers-reduced-motion` |
| Public site footer (`apps/web/src/components/Footer.tsx`, a badge overlapping the closing section, no separate name text) | disc | 128 px |

### 7.2 Colour tokens (derived from the logo)

Logo colours sampled from the file (new logo, D-54): cream disc `#FEF7EC`, chocolate outline/"HARU" `#753418`, rose heart/"COOKIES" `#E76B8D`, biscuit `#F8D090`.

The theme mirrors the logo: mostly cream and chocolate, with rose as the accent (D-56, replacing D-54's rose primary). Main buttons are the logo's chocolate; rose marks what is selected or clickable (selected nav item, links, focus ring); panels are a neutral oat rather than pink or peach.

Tokens are defined once in `apps/admin/src/app/globals.css` (the public site has its own tokens in `apps/web/src/app/globals.css`) (`:root`, mapped through Tailwind v4 `@theme inline`). Components use **only** token utilities (`bg-primary`, `text-muted-foreground`, …). Hex values appear nowhere else (lint rule: forbid `#[0-9a-f]{3,8}` and `[color:` arbitrary values in `src/**/*.tsx`). The public site (`web/app/globals.css`) has its own palette: the trial pink theme of D-58, under its own names (D-59).

| Token | Value | Use | Contrast (measured) |
|---|---|---|---|
| `--background` | `#FDF8F1` | page (cream) | — |
| `--foreground` | `#3F1D0E` | body text (dark chocolate) | 14.26:1 on background |
| `--card` / `--popover` | `#FFFFFF` | surfaces | fg 15.07:1 |
| `--primary` | `#753418` | primary buttons (logo chocolate) | white text 9.29:1, as text on bg 8.79:1 |
| `--primary-hover` | `#5E2912` | hover/pressed | white text 11.65:1 |
| `--primary-foreground` | `#FFFFFF` | text on primary | — |
| `--primary-strong` | `#9A2E52` | rose text: links, selected nav item, pink text on pink surfaces | 7.27:1 on card, 6.88:1 on bg, 6.33:1 on accent |
| `--brand` | `#E76B8D` | logo rose: **decorative only**: hearts, logo-like flourishes, chart series 1 | 2.87:1 on bg, so **never** text (not even large), never the focus ring, never behind white text (3.05:1) |
| `--secondary` / `--muted` | `#F6EEE5` | secondary buttons, muted panels, table header, hover (oat) | fg 13.12:1 |
| `--muted-foreground` | `#7A5444` | secondary text, hints | 6.25:1 on bg, 5.75:1 on muted, 6.61:1 on card |
| `--accent` | `#FCEBF0` | blush: selected nav background, highlights | fg 13.12:1, primary-strong 6.33:1 |
| `--accent-foreground` | `#3F1D0E` | | |
| `--border` | `#EDE2D5` | decorative dividers, card outlines, secondary-button hover | (decorative); fg 11.80:1 on it |
| `--input` | `#A0806F` | form control borders | 3.42:1 on bg, 3.61:1 on card (≥ 3:1 non-text) |
| `--ring` | `#B03A62` | focus outline, 2 px + 2 px offset (rose, so focus stands out from chocolate buttons) | 5.48:1 on bg, 5.79:1 on card, 5.04:1 on accent |
| `--destructive` | `#B42318` | delete/reverse buttons (a clear red, distinct from the chocolate primary) | white 6.57:1, as text 6.22:1 on bg |
| `--destructive-foreground` | `#FFFFFF` | | |
| `--success` / `--success-bg` | `#1B5E20` / `#E3F1E4` | in stock, confirmed | 6.73:1 |
| `--warning` / `--warning-bg` | `#8A5A00` / `#FDF0C4` | low stock, estimate-only | 5.20:1 |
| `--cookie` | `#C8843A` | decorative/illustrative only (chart series 2, icons) | 3.08:1 on white, so never used for text |

Light theme only in v1 (D-11). Tokens are named so a dark theme can be added by overriding `:root` values later.

Status is never shown by colour alone. Badges always include text, and an icon where space allows (e.g. "⚠ Low stock", "✓ Confirmed").

### 7.3 Typography

- Headings: **Fredoka** (rounded and friendly, echoes the logo lettering), weights 500–600, via `next/font/google`.
- Body and numbers: **Nunito** (its `tnum` feature works, D-21). All numeric cells use `tabular-nums` and are right-aligned.
- Base size 16 px (inputs ≥ 16 px so iOS doesn't zoom). Line height 1.5.

### 7.4 Layout and breakpoints

Tailwind defaults: `sm 640`, `md 768`, `lg 1024`, `xl 1280`, `2xl 1536`. Test widths: **360, 768, 1280, 1920**.

| Range | Navigation | Content |
|---|---|---|
| < 768 (mobile) | Top bar (logo + page title + menu button) opens a left **Sheet** drawer. A sticky bottom **quick-action bar** has: Add stock · Calculate · Record bake | Single column, stacked forms, tables rendered as **cards** |
| 768–1023 (tablet) | Collapsible icon rail, expands on demand | Two-column forms where useful, cards or compact tables |
| 1024–1535 (laptop) | Persistent sidebar (logo + labels) | Full tables, multi-column forms, dashboard grid |
| ≥ 1536 (desktop) | Persistent sidebar | `max-w-screen-2xl` content, wider reports, side-by-side panels (e.g. calculator inputs and results) |

Rules:

- No horizontal **page** overflow at any test width. E2E checks `document.documentElement.scrollWidth <= window.innerWidth` on every core page.
- `<ResponsiveTable>` renders a `<table>` at `md+` and a card list below `md` from the same column definitions. Wide report tables that must stay tabular scroll inside their own `overflow-x-auto` region, with a visible shadow/fade affordance and `tabindex="0"` + `aria-label`.
- Touch targets ≥ 44×44 px (shadcn defaults are adjusted: `h-11` buttons and inputs).
- `min-w-0` on flex/grid children so long names wrap instead of overflowing.

### 7.5 Accessibility (WCAG 2.2 AA)

Labelled inputs (`<Label htmlFor>`), errors linked with `aria-describedby` + `aria-invalid`, and an error summary at the top of long forms that receives focus on a failed submit. A visible focus ring (`--ring`). A skip-to-content link. Landmarks (`header`, `nav`, `main`). `aria-live="polite"` for toast and calculator result updates. Dialogs trap focus (Radix). `prefers-reduced-motion` is respected. Page `<title>` follows the pattern "Page · HARU Admin". Axe runs in every e2e page test with zero serious/critical violations.

### 7.6 Printable recipe sheet

`/calculator/[id]/print` (and a temporary-calculation equivalent through query params validated by Zod) is a print-optimized page. It shows the logo header, cookie type and version, cookies × weight, total dough, the ingredient table with display quantity (and the whole-count note for pieces), and an optional cost section (toggle, off by default when sharing). It is A4 and mobile-share friendly and uses `@media print` styles. "Share" uses the Web Share API when available, otherwise copies a plain-text version.

## 8. Testing strategy

### 8.1 Layers

| Layer | Tool | Scope | Runs in |
|---|---|---|---|
| Unit | Vitest (`unit` project, node env) | every `*.calc.ts`, `lib/*`, Zod schemas | `pnpm test` |
| Integration | Vitest (`integration` project) against `haru_test` Postgres | services: transactions, ledger, WAC under locks, idempotency, reversal, authz of actions | `pnpm test:integration` |
| Component | Vitest + Testing Library (jsdom) | only for non-trivial client logic (e.g. calculator live preview) | `pnpm test` |
| E2E | Playwright + axe | critical journeys, responsive overflow at 4 widths, a11y | `pnpm test:e2e` |

`pnpm verify` = lint + typecheck + test + test:integration + build. A milestone is not done until `pnpm verify` and `pnpm test:e2e` (for UI work) pass locally and the output has been seen.

Coverage: `*.calc.ts` and `lib/` ≥ 95 % lines and branches (enforced through Vitest thresholds on those globs). Overall coverage is not targeted.

Integration DB: `docker compose` runs Postgres. The test setup runs `prisma migrate deploy` on `haru_test` once per run, and each file truncates all tables (except the migration history) before it starts (`tests/helpers/db.ts`). Tests never touch the dev DB: `tests/helpers/test-database.ts` refuses any database whose name does not end in `_test` (D-17).

### 8.2 Golden examples (write these tests first)

These numbers are checked by hand and must appear literally in tests (`tests/helpers/golden.ts`).

| ID | Scenario | Expected |
|---|---|---|
| G-01 | Plan example: base dough 600 g, 12 cookies × 50 g | total 600 g, factor 1.0000 |
| G-02 | Plan example: base 600 g, 12 × 70 g | total 840 g, factor **1.4000** |
| G-03 | Egg line 1 piece, factor 1.4, egg WAC Rs. 60.00 | display **1.4**, cost qty **2**, line cost **Rs. 120.00** |
| G-04 | WAC: stock 500 g @ Rs. 2.00/g; buy 2 × 500 g packs @ Rs. 1,100.00 | stock 1,500 g; total Rs. 2,200.00; new WAC **2.13333333** (stored, 8 dp); value Rs. 3,200.00 |
| G-05 | Consume 300 g after G-04 | cost **Rs. 640.00**, WAC unchanged, stock 1,200 g |
| G-06 | Integer egg guard: 3 eggs in base 900 g, scale to 300 g | scaled **1.0000**, cost qty **1** (not 2). And 3 eggs, base 600 g, 10 × 120 g → scaled 6, cost qty **6** (not 7) |
| G-07 | Oven 90 min @ Rs. 150 = Rs. 225.00, doughs 600 g + 900 g | Rs. **90.00** + Rs. **135.00** |
| G-08 | Oven Rs. 100.00 split across three equal doughs | **33.3334** + 33.3333 + 33.3333 = 100.0000 (largest remainder, tie → first item) |
| G-09 | Single type, 45 min | receives all of Rs. 112.50 |
| G-10 | Dough estimate: flour 300 g, butter 200 g, milk 50 ml @ 1.03 g/ml, 2 eggs @ 50 g | **651.5 g** |
| G-11 | Session ingredients Rs. 1,000.00 + oven Rs. 225.00, 24 produced, 2 waste | cost/cookie **Rs. 51.04** (51.0416…), saleable 22, cost/saleable Rs. 55.68 |
| G-12 | Purchase into zero stock with stale WAC 1.80 at Rs. 2.10/g | new WAC **2.10** (stale WAC ignored) |
| G-13 | Consume more than stock | `INSUFFICIENT_STOCK`, nothing written |
| G-14 | `formatLKR(1234.5)` / `formatLKR(0.005)` | `Rs. 1,234.50` / `Rs. 0.01` (half-up) |
| G-15 | Estimate unit cost with no WAC; options 500 g @ Rs. 900 and 1000 g @ Rs. 1,700 | **1.70/g** (cheapest per unit), source `LATEST_PRICE` |

### 8.3 Integration tests that must exist

- Purchase updates stock, WAC and ledger in one transaction. A forced failure after the movement insert leaves no trace.
- Concurrent purchases on the same ingredient (`Promise.all` × 10) give the same final WAC as running them sequentially.
- **Double confirmation**: two parallel `confirmSession` calls lead to exactly one CONFIRMED, one `ALREADY_CONFIRMED`, and exactly one set of movements.
- Confirm with insufficient stock: returns all shortages, session stays DRAFT, no movements.
- Reversal restores stock and writes linked REVERSAL movements. A second reversal is rejected.
- Draft/cancelled sessions never create movements.
- Stock ledger replay: for each ingredient, Σ `qty_delta` = `stock_qty`, and the last `avg_unit_cost_after` = `avg_unit_cost`.
- Every action rejects an unauthenticated call (table-driven test across exported actions).
- `stock_movements` UPDATE/DELETE is rejected by the DB trigger.
- New recipe version on edit. Old version unchanged and still referenced by sessions and calculations.

### 8.4 E2E journeys

Login/logout and redirect when signed out · create ingredient with options + opening stock · record purchase with price change · create cookie type + recipe, then edit to get v2 · temporary and saved calculation + print page · draft multi-type session → confirm → stock decreased → reverse. Each journey runs at 360 and 1280. Every core page gets an overflow + axe check at all four widths.

## 9. Security

- **Authentication**: Better Auth email/password. Public sign-up is disabled (`disableSignUp`). `scripts/create-admin.ts` (`pnpm admin:create`, `--reset`) creates or resets admins from the terminal; a reset revokes all of that admin's sessions. Passwords need at least 12 characters (max 128) and are hashed by Better Auth (scrypt). Emails are stored lower-cased (CHECK constraint). Sessions are DB-backed with `httpOnly`, `SameSite=Lax` cookies, `Secure` whenever `BETTER_AUTH_URL` is https (plain http is accepted only for localhost/127.0.0.1), 7-day expiry (Better Auth extends the DB row daily, but Server Components can't rewrite the cookie, so in practice a session lasts at most 7 days from sign-in), no cookie cache (so sign-out and disabling take effect immediately). Disabled users (`disabled_at`) can't sign in (the session-create hook answers exactly like a wrong password) and their existing sessions are rejected by `requireAdmin()`. Disabling is done in the database for now (no UI or CLI flag in v1). Sign-in is rate limited twice (D-25): per client IP (5 per 60 s, Better Auth, DB storage) and per account (10 per 15 min, keyed by a SHA-256 of the email, cleared on success). The login form shows one generic message for unknown email, wrong password and disabled account. The only public HTTP endpoint is `POST /api/auth/sign-in/email` (JSON bodies only, otherwise 415); every other Better Auth path answers 404 (D-24). The `auth_sign_in_attempts` table drops rows from finished windows on every attempt. Sign-out ends the session on the server, then does a full page load to `/login` so no admin page stays in memory.
- **Authorization**: `requireAdmin()` (in `lib/auth/guard.ts`, `server-only`) reads the session on the server and redirects to `/login` (by throwing) if it is missing, expired, forged or belongs to a disabled user. It is called in **every** `actions.ts` function (first statement), every route handler (except the sign-in endpoint above), and the `(admin)/layout.tsx` (through the account menu, inside `<Suspense>`) **plus** each page (layouts don't re-run on every navigation). It is deduplicated per request with React `cache` and must never run inside `"use cache"`. `proxy.ts` only redirects requests without a session cookie, keeping the deep link in `?next=` (validated by `safeRedirectPath` before and after URL normalisation, so it can't be an open redirect). With a stale cookie the proxy lets the request through and `requireAdmin()` redirects to plain `/login`, dropping the deep link. Static and runtime tests enforce all of this (`tests/unit/authz-coverage.test.ts`, `tests/integration/auth/actions-authz.test.ts`).
- **Input**: every action uses Zod `safeParse` on `unknown` input. Decimal strings are validated by regex and range before `new Decimal`. Unknown keys are stripped. Costs and totals from the client are ignored and recomputed.
- **CSRF**: Server Actions accept only POST with an Origin check (Next built-in). Better Auth checks origin and Fetch Metadata on its routes (explicitly enabled, because it skips the check when `NODE_ENV=test`), and the route handler accepts only `application/json` (415 otherwise), which a cross-site form can't send. `trustedOrigins` is the `BETTER_AUTH_URL` origin (plus its localhost/127.0.0.1 twin when local). `serverActions.allowedOrigins` is unset (same-origin only). Forms use `method="post"` so a submit before hydration never puts a password in the URL.
- **SQL**: Prisma query API, and tagged-template `$queryRaw` only for row locks and reports. `$queryRawUnsafe` and `$executeRawUnsafe` are banned by an ESLint rule.
- **Headers** (`next.config`): `Content-Security-Policy` (D-48: `default-src 'self'`; scripts and styles from this origin plus inline, no `eval` in production; `img-src 'self' data: blob:`, `connect-src`/`font-src`/`form-action`/`base-uri` `'self'`, `object-src 'none'`), `Cross-Origin-Opener-Policy: same-origin`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera/mic/geolocation off), `frame-ancestors 'none'`. Plus `robots: noindex` on every page.
- **Secrets**: `.env` is never committed and `.env.example` documents the keys (`DATABASE_URL`, `DATABASE_URL_TEST`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, optional `IMAGE_STORAGE_DIR`). `env.ts` validates them at startup.
- **Logging**: structured `console` in v1. Never log passwords, tokens, cookies or full request bodies. Log action name, admin id and error code.
- **Audit**: `created_by_id` on business rows. The stock ledger is append-only (trigger). Confirm/cancel/reverse record who and when. Reversals require a reason.
- **Uploads** (D-43): cookie type images through a Server Action (`requireAdmin`, Zod; body limit 2,200 kB). JPG/PNG/WebP up to 2 MB, type read from the first bytes, at most 40 MP decoded, re-encoded by `sharp` to WebP ≤ 1,200 px without metadata, stored as `<uuid>.webp` in `IMAGE_STORAGE_DIR/cookie-types` (outside `public/`, default `storage/cookie-images`). Served only by `GET /api/cookie-types/[id]/image` (`getAdmin()` → 401, `nosniff`, `private` cache); stored names must match the UUID pattern, so a path can't escape the folder.
- **Backups**: `pnpm backup` / `pnpm restore` (`scripts/backup.sh`, `restore.sh`: `pg_dump -Fc` + the image folder, SHA-256 checksums, restore in one transaction after typing the database name; passwords go through `PG*` variables, never the command line). Round trip tested in `tests/integration/operations/backup-restore.test.ts`. Procedure and scheduling: `docs/OPERATIONS.md`. Choosing hosting stays out of scope.

## 10. Decision log

Entries D-01 to D-60 were written while v1 was built milestone by milestone (M0 to M12, from the retired `docs/IMPLEMENTATION_PLAN.md`) and cite "the plan" (`HARU_Admin_System_Plan.md`, now §0) and old paths (`src/`, `prisma/`, `web/`, now under `apps/` and `packages/`). They are kept as written, as history.

| ID | Date | Decision | Reason |
|---|---|---|---|
| D-01 | 2026-10-17 | Confirmed baking **deducts whole pieces** (rounded up per item), the same count used for costing. | Owner decision. A partial egg can't be returned to stock, and consumption then matches cost. |
| D-02 | 2026-10-17 | Each ingredient has `grams_per_unit` (g = 1 fixed, ml default 1, piece required). The dough estimate sums `qty × grams_per_unit`. | Owner decision. Plain summing would count 2 eggs as 2 g and treat ml as g. |
| D-03 | 2026-10-17 | `cookies_produced = saleable + waste`. Cost/cookie divides by produced (plan §13). Cost/saleable is also shown, for information only. | Owner decision. Matches the plan wording. |
| D-04 | 2026-10-17 | Several named admins with equal rights. No self sign-up. CLI creates users. | Owner decision. Attributable audit trail. |
| D-05 | 2026-10-17 | `recipes` table = cookie type identity (plan §9). Every recipe save creates a new immutable version. | The plan names `recipes` as "cookie recipe identities". "Always new version" is simpler and safer than "new version only if used". |
| D-06 | 2026-10-17 | When stock hits 0 the last WAC is kept for estimates. The next purchase into zero stock sets WAC = purchase unit cost. Estimates fall back to the cheapest latest option price. | The calculator must work when stock is empty, and WAC of zero stock is undefined. |
| D-07 | 2026-10-17 | Auth via **Better Auth** instead of hand-rolled sessions or Auth.js. | Maintained library with email/password, DB sessions, rate limiting and a Prisma adapter. Hand-rolled auth is a common source of security bugs. Auth.js credentials support is deliberately limited. |
| D-08 | 2026-10-17 | Concurrency control: `SELECT … FOR UPDATE` on ingredient rows (sorted ids) inside a transaction, a conditional status update for confirmations, and unique idempotency keys on ledger and create forms. | Correct WAC under concurrent writes without serializable-retry complexity. |
| D-09 | 2026-10-17 | Reversals return stock at the original movement's unit cost. Past WAC is not recomputed retroactively. | Standard perpetual-WAC behaviour, auditable and simple. Small drift is acceptable and visible in the ledger. |
| D-10 | 2026-10-17 | A session has at most one item per recipe version. Separate oven runs are a future enhancement (plan §7). | Keeps allocation unambiguous. |
| D-11 | 2026-10-17 | Light theme only in v1. Tokens allow a dark theme later. | Not in the plan. Halves the contrast-verification work. |
| D-12 | 2026-10-17 | `--primary` is `#D81B55`, not the logo's `#FB2562`. Logo pink is used only for accents, the focus ring and large text. | White on `#FB2562` is 3.79:1 and fails WCAG AA for normal text. `#D81B55` keeps the hue at 4.99:1. |
| D-13 | 2026-10-17 | Estimated cost = snapshot with estimate unit costs when the draft or saved calculation was last saved. Actual cost = at confirmation with the real WAC + oven. | The plan requires both but doesn't define them. |
| D-14 | 2026-10-17 | Baking date is a `date` in `Asia/Colombo`. Timestamps are `timestamptz`. | Single-location business. Avoids off-by-one-day reports. |
| D-15 | 2026-10-18 | Keep Next.js `cacheComponents` + `partialPrefetching` on (the 16.4 scaffold default). Session reads (M1) must sit behind `<Suspense>`, following the bundled guide `node_modules/next/dist/docs/01-app/02-guides/authentication-with-cache-components.md`. | Next says both become the only mode in the next major version. Turning them off now would only mean migrating later. |
| D-16 | 2026-10-18 | The health check is a CLI (`pnpm health [url]`: env, DB connection, pending migrations, and optionally a running app). There is no public `/api/health` route. | CLAUDE.md requires `requireAdmin()` in every route handler, and hosting is out of scope. Revisit when hosting is chosen (e.g. a minimal liveness route that reveals nothing). |
| D-17 | 2026-10-18 | The integration setup uses `prisma migrate deploy` plus truncation instead of `migrate reset`. | Never destructive, even if misconfigured. Prisma 7 also blocks `migrate reset` from AI agents without user consent. |
| D-18 | 2026-10-18 | Versions: TypeScript 6.0 (not 7), Prisma 7.10 (not the 8.0 RC), ESLint 9 (not 10). Prisma 7 uses the `prisma-client` generator (output `src/generated/prisma`, gitignored, generated on `postinstall`), `prisma.config.ts` and the `@prisma/adapter-pg` driver adapter. | typescript-eslint supports TS < 6.1. Better Auth supports Prisma ≤ 7. `eslint-plugin-react` supports ESLint ≤ 9. |
| D-19 | 2026-10-18 | The shadcn/ui "radix-nova" preset is adapted to our rules: 44 px button and input heights, 16 px input text, token-only colours (no `dark:` variants, no `bg-black`), a solid `destructive` button, and a full-opacity `ring` focus ring. Its `cn` helper comes from the official `cn` package (shadcn-ui/cn) instead of clsx + tailwind-merge. | ARCH §7.2, §7.4, §7.5 and D-11. |
| D-20 | 2026-10-18 | Tablet (768–1023 px): an icon rail with tooltips, plus an "Expand menu" button that opens the same drawer as on phones. | This is "expands on demand" (§7.4) with one drawer component instead of two navigation implementations. |
| D-21 | 2026-10-18 | Nunito's `tnum` works. An e2e test checks that `1111111111` and `0000000000` render at equal widths with `tabular-nums`. Inter isn't needed. | §7.3 asked M0 to confirm this. |
| D-22 | 2026-10-18 | `pnpm dev` and `pnpm start` bind to `127.0.0.1`, not Next's default `0.0.0.0`, until hosting is decided. | Security review: while auth is being built, the app must not be reachable from the local network. |
| D-23 | 2026-10-18 | Raw SQL lint: besides the `*Unsafe` methods, ESLint bans `Prisma.raw()` and calling `$queryRaw`/`$executeRaw` as a function, so only tagged templates are allowed. The Prisma import ban also covers `./db`, `../db` and template-literal `import()`. Named CSS colours (`red`, `white`…) are banned in colour positions: arbitrary Tailwind values, colour attributes such as `fill`, and colour style keys. They stay allowed as text, so cookie names like "Chocolate" are fine. | Bypasses found by the M0 security and QA reviews. Each one is pinned by a test in `tests/helpers/`. |
| D-24 | 2026-10-18 | The login form posts to Better Auth's HTTP endpoint (`/api/auth/sign-in/email`), not a Server Action. The route handler forwards only that path, with a JSON body; GET and every other path (sign-up, password reset, update-user, list-sessions…) return 404. Sign-out is a Server Action (`requireAdmin()` → `auth.api.signOut` → redirect). | Better Auth applies its rate limiter only to requests through its HTTP handler, not to `auth.api.*` calls. An allow-list is safer than disabling paths one by one as Better Auth adds endpoints. |
| D-25 | 2026-10-18 | Sign-in has a per-account limit (10 attempts per 15 min, table `auth_sign_in_attempts`, one atomic tagged-template upsert, key = SHA-256 of the lower-cased email) on top of Better Auth's per-IP limit (5 per 60 s). A successful sign-in clears the account's count. | Next.js fills in `X-Forwarded-For` only when it is missing, so a client can rotate it and dodge a per-IP limit. Trade-off: someone who knows an admin's email can lock that account for up to 15 minutes; acceptable for a local, two-admin app and revisited with hosting (M11). |
| D-26 | 2026-10-18 | E2E runs the production build against `haru_test` with a secret generated per run. A Playwright `setup` project truncates `haru_test`, seeds an admin and saves a signed-in state that the viewport projects load. Sign-in tests create their own admin and send their own `X-Forwarded-For`. Don't run `pnpm test:e2e` and `pnpm test:integration` at the same time. | Keeps e2e data out of the dev DB, needs no secret in `.env` or in git, and stops parallel projects from tripping each other's rate limits. |
| D-27 | 2026-10-18 | `auth.ts` creates the Better Auth instance lazily (`getAuth()`), and `env.ts` requires `BETTER_AUTH_SECRET` (≥ 32 chars) and `BETTER_AUTH_URL` (https, or http on localhost/127.0.0.1). The dev DB password is **not** rejected in production. | `next build` imports route modules, so a top-level instance would make the build need the secret. `pnpm start` and e2e run `NODE_ENV=production` against the local Docker DB, so rejecting its password would break them; hosting (and production secrets) is out of scope until M11. |
| D-28 | 2026-10-18 | The oven rate is stored in `settings` as text at 4 dp (`"150.0000"`), validated by Zod with a regex plus a BigInt-cents range check (> 0, ≤ 100,000, ≤ 2 dp). `pnpm db:seed` creates it only if missing. If the row is missing, `getOvenRate()` returns the plan's Rs. 150.0000. The auth and settings tables share one migration (`init_auth_settings`). | `lib/decimal` arrives in M2. Integer cents avoid JS floats without it. The fallback is the business rule itself, so a fresh database still costs correctly. |
| D-29 | 2026-10-18 | The nonce-based script CSP from §9 is deferred to M11. Until then the static headers (`frame-ancestors 'none'`, nosniff, referrer and permissions policies) apply, and the app renders no user-supplied HTML. | A per-request nonce makes every page dynamic, which conflicts with the static shell (D-15). The security review rated the gap low because there is no HTML injection point today. |
| D-30 | 2026-10-18 | Low stock means a threshold above 0 is set and stock is **at or below** it. A threshold of 0 (the default) means no warning. | The plan asks for low-stock alerts but gives no rule. "At or below" warns before running out; 0 lets an ingredient opt out. |
| D-31 | 2026-10-18 | Ingredient names are trimmed and their inner spaces collapsed. Uniqueness is case-insensitive through a `name_key` column with a unique index, set to Postgres' `lower(name)` by a trigger (JavaScript's `toLowerCase()` disagrees for letters such as final σ and dotted İ, which made an earlier CHECK reject valid names). Names are also NFC-normalised. A pack size's `label` is `NOT NULL DEFAULT ''`, so the `(ingredient_id, pack_size, label)` unique key also works without a label. | Prisma can't model an expression index or `NULLS NOT DISTINCT`, and a hand-made one would drift from the schema. |
| D-32 | 2026-10-18 | Domain maths uses a decimal.js clone (`lib/decimal.ts`), never Prisma's Decimal. Inputs pass `parseDecimal` (plain digits, a dp limit, a range; no exponents, NaN or signs unless allowed) before `new Decimal`. Unit coverage thresholds (95 % lines and branches) cover `lib/**` and `**/*.calc.ts`, excluding `lib/db.ts` and `lib/auth/**`, which need a database and are covered by the integration suite. | Calc files must not import Prisma (§3.2), and string conversion at the boundary keeps the two Decimal classes apart. |
| D-33 | 2026-10-18 | Costs for stock coming in (opening stock, positive adjustments) are typed per kg (g ingredients), per L (ml) or per piece, and stored per base unit at 8 dp. Costs are shown the same way (`formatUnitCost`). | People price ingredients per kg or per pack, not per gram. A per-gram field would need 4+ decimals to type and would show Rs. 0.00 for cheap items. |
| D-34 | 2026-10-18 | Inventory rules beyond the plan. (1) The base unit is locked once any movement exists (service check plus a DB trigger). It is also locked while active pack sizes exist, because their sizes are in the old unit. When it does change, archived pack sizes are deleted: nothing can reference them yet, and they would otherwise be restorable in the wrong unit. (2) `ingredient_purchases` is append-only like the ledger (trigger), with CHECKs `total_cost = price_per_pack × packs` and `base_qty = pack_size × packs`. (3) The price per pack must be above 0. The purchase date can't be in the future (Asia/Colombo) or before 2000. (4) Pieces are counted in whole numbers in packs, stock changes and `consumeStock`. Every movement's quantity is rounded to 4 dp before the stock is computed, so `qty_delta` and `stock_after` always replay exactly (scaled baking quantities have more dp). A purchase stores the pack label it was bought under (`pack_label`). (5) Reversing a purchase is refused if the stock left would be worth less than 0 (`VALUE_BELOW_ZERO`), as well as when stock is short. (6) Archived ingredients and pack sizes can't be bought or adjusted until restored. (7) Opening stock, adjustments and waste are one page (`/inventory/[id]/stock`), not dialogs, and the price-change confirmation is an inline checkbox. | Each closes a way to record wrong history or a negative value. Pages instead of dialogs avoid adding a dialog primitive and work the same on phones. |
| D-35 | 2026-10-18 | `proxy.ts` answers a real `404` for a signed-in request whose URL id can't be a UUID (`lib/route-ids.ts`). A well-formed id that doesn't exist renders the not-found page with status `200` and `noindex`. | Pages stream behind `loading.tsx`, so `notFound()` comes after the `200` headers (Next.js "Status codes"). Proxy checks only the id's shape; looking up the row there would duplicate the page's query. A private admin app doesn't need search-engine-perfect status codes. |
| D-36 | 2026-10-18 | Create forms reset with a fresh idempotency key when Next shows their page again (`useResetOnReturn`). E2E runs with 2 Playwright workers. Row-level links in lists don't prefetch. | Next keeps visited pages mounted but hidden (React Activity), so returning to the stock page restored a submitted form with its old key: the next save would have replayed the first one. With 4 workers, one production server (with password hashing on its main thread) queued requests for over 10 s and tests timed out at random. 2 workers passed the full suite and finished faster. Prefetching every ingredient row rendered every detail page on each visit to the list. |
| D-37 | 2026-10-18 | Recipe integrity is also enforced in the database (migration `recipes_and_versions`): `recipe_versions` rejects DELETE and any UPDATE except `archived_at`; `recipe_ingredients` is append-only; the current version must be an unarchived version of the same recipe and can't be archived; piece lines must be whole numbers; lines can only be inserted in the transaction that inserted their version, and share-lock their ingredient row; a version without a measured weight needs an estimate above 0 (migration `recipe_integrity_fixes`, from QA). The ingredient base-unit lock (D-34) now also applies once any recipe line uses the ingredient. The service checks the same rules first, so users get field errors, not database errors. | Plan §5 and D-05: old versions stay exactly as historical sessions used them. Recipe quantities are in the base unit, so changing the unit would silently change every recipe. |
| D-38 | 2026-10-18 | Recipe saves carry a form `idempotency_key` (unique on `recipe_versions`) and the `baseVersionId` the form was opened on. The same key returns the first saved version (only for the same form: a key already used for another cookie type, or a create with a different name, is refused with `FORM_REUSED`); a save whose base is no longer current is refused with `STALE_VERSION` ("reload"). Saves lock the cookie-type row, and share-lock the line ingredients through `inventory/service.lockIngredientsForRecipe`. `normalizeName` moved to `lib/names.ts` and `baseQtyFromInput` to `lib/units.ts`, so recipes don't import inventory's schemas. | §6.4 listed only create-type forms, but every recipe save creates a row: a double-click would save two identical versions, and two admins editing at once would silently replace each other's edit. |
| D-39 | 2026-10-18 | Recipe costs are read at today's estimate unit costs (§4.6), recomputed on every read, not stored. A recipe's cost source is its weakest line's: `NONE` if any line has no price (totals flagged incomplete), else `LATEST_PRICE` if any line is priced from a pack size, else `WAC` (`recipeCostSource`). Recipes get unit costs through `inventory/queries.estimateUnitCosts`. Validation errors from Server Actions now keep the full field path (`lines.0.qty`), the same keys services use. Recipe costs are never stored, so queries return them unrounded (`Decimal.toFixed()`) and they are rounded once, for display, exactly like the editor's live preview (M5 QA D4). | The plan's list shows one cost-source badge per cookie type, and a recipe priced partly from pack sizes is only as reliable as those prices. Before this, every line error collapsed onto `lines`, so the editor couldn't mark the wrong row. |
| D-40 | 2026-10-18 | Saved calculations are immutable in the database (migration `recipe_calculations_and_cost_snapshots`): `recipe_calculations` rejects DELETE and any UPDATE except `archived_at` (so no renaming); `cost_snapshots` is append-only and a calculation's snapshots can only be inserted in the transaction that inserted the calculation (as recipe lines, D-37); CHECKs keep counts, weights and costs in range and `total_dough_g = cookies × cookie_weight_g`. `cost_snapshots` starts with only the `recipe_calculation_id` parent; M7 adds the session parents. | M6 acceptance: a saved calculation keeps its numbers after prices change, and the snapshot is immutable. Adding the baking columns now would create foreign keys to tables that don't exist yet. |
| D-41 | 2026-10-18 | The calculator's optional expected oven time (§4.10) is costed at the current oven rate setting: oven = minutes / 60 × rate, all of it to the one cookie type. A saved calculation stores it as its own ESTIMATED `OVEN` snapshot (meta: minutes, rate) next to `INGREDIENT`, and `recipe_calculations.cost_per_cookie` is the estimated total per cookie (ingredients, plus the oven when given), like a session's cost per cookie. `ovenCost` moved from `baking/session.calc.ts` to `calculator/scale.calc.ts` (baking re-exports it), so the calculator uses the same formula without a circular import. | One formula for calculator and baking; components stay separate (§4.11), so reports can still compare ingredient costs alone. |
| D-42 | 2026-10-18 | The "only in the transaction that inserted the parent" guards (recipe lines, D-37; calculation snapshots, D-40) compare a new `inserted_xact xid8 DEFAULT pg_current_xact_id()` column on `recipe_versions` and `recipe_calculations` with `pg_current_xact_id()` instead of the parent row's `xmin` (migration `insert_transaction_guards`). The immutability triggers already refuse changing that column. Saved calculations display their money from the exact line snapshot and the oven minutes and rate it recorded, rounded once at display (the 4 dp columns stay for reports), and saves whose totals don't fit the columns are refused with `TOO_LARGE`. | M6 QA D1: any UPDATE gives a row a new `xmin`, so a no-op archive update let a later transaction add snapshots or lines. D3: rounding the 4 dp total again for display could be a cent off the preview. D4: valid extreme inputs crashed the save. |
| D-43 | 2026-10-18 | Owner scope decisions: CSV export of reports, report charts and demo seed data move to the backlog; the calculator's expected oven time stays (built in M6); cookie type images stay in v1 as a simple upload in M11 (business plan §5 lists an optional image). Forms with an error summary (recipe, cookie type, ingredient, purchase, stock change) focus the summary after a failed submit (`shouldFocusError: false`); short forms without one (pack size, reversal, oven rate, sign-in) keep focusing the first invalid field. | Keep v1 small without dropping anything the business plan names. The focus rule follows ARCH §7.5 (summary on long forms) and M5 QA D5. |
| D-44 | 2026-10-18 | Baking integrity is enforced in the database too (migrations `baking_sessions`, `baking_session_transitions`): sessions are never deleted, start as drafts and move only DRAFT → CONFIRMED/CANCELLED and CONFIRMED → REVERSED; a non-draft session can only get its reversal fields and a one-time `corrected_by_session_id`; items change only while their session is a draft; a draft's `ESTIMATED` snapshots are replaced (deleted and re-inserted) on each save rather than versioned; `ACTUAL` snapshots and `baking_consumption` need a confirmed session. Session bounds: oven and preheat 0–1440 min, temperature 1–400 °C, notes ≤ 1000 characters. M8 narrows the confirm-time rules to the confirming transaction and lets it write item costs. | Same approach as recipes and calculations (D-37, D-40): the rule that confirmed sessions are corrected only by reversal holds even against a bug in the service. Replacing a draft's estimates keeps `(parent, kind, component)` unique and needs no revision column; estimates of a draft are working numbers, not history. |
| D-45 | 2026-10-18 | Draft saves (M7): the editor sends inputs only (date, oven hours + minutes, optional temperature/preheat/notes, items); the server reads each version at today's estimate unit costs and writes ESTIMATED `INGREDIENT` and `OVEN` snapshots per item (amount and per cookie produced) and per session (totals; the session's oven meta holds minutes and rate; `meta.complete` flags missing prices). Every save replaces the items and estimates, bumps `lock_version` and keeps the rate snapshot taken at creation. Save and cancel need the `lock_version` the form was opened on: a mismatch is `STALE` ("reload"), a non-draft is `NOT_DRAFT`; a repeated cancel succeeds. Create replays by form key (`FORM_REUSED` when any field differs). A factor that rounds to 0 at 10 dp is `TOO_SMALL`; notes refuse NUL (Postgres text can't hold it). New items can't use archived versions or cookie types (`VERSION_UNAVAILABLE`, per item field), but a draft keeps the ones it already has. Baking dates run 2000–2099, so a planned bake can be drafted ahead. | The plan doesn't define these details. Replacing is the simplest correct edit of a working estimate (D-44); keeping already-added archived versions means archiving a cookie type never strands an open draft. |
| D-46 | 2026-10-19 | Confirmation (M8) locks the session row (`FOR UPDATE`), checks DRAFT and the reviewed `lock_version`, deducts through `inventory.consumeStock` (all shortages at once, nothing written), writes item costs while still a draft, then flips to CONFIRMED with the session costs and `confirmed_xact = pg_current_xact_id()`, then inserts consumption and ACTUAL snapshots; triggers (migration `baking_confirmation`) accept those two only from that transaction. Actual ingredient cost = the ledger value of the movements. Reversal locks the row, returns every consumption movement via `inventory.reverseMovements` and sets REVERSED with a required reason; "Duplicate as new draft" is allowed only for a reversed session, at today's rate and prices, linked once (a repeat returns the same draft). | A status CHECK needs the costs in the same statement as the flip, so the row lock (not the flip) is the first guard; `confirmed_xact` follows D-42 so no later transaction can add actual costs. Using the ledger value keeps session costs reconciling with the stock ledger for M10 (owner-confirmed 2026-10-19 over Σ qty × WAC rounded once, which can differ by Rs. 0.0001 per line). The database checks who may write these rows, not that they match the ledger: that consistency rests on the service and its tests. |
| D-47 | 2026-10-19 | Dashboard and reports (M9, M10) read through `reports/queries.ts` (plus `recipes.listVersionCosts`, `baking.listSessions`, `recipes.listCookieTypes`). Session reports cover CONFIRMED and REVERSED sessions by baking day; reversed ones are listed with a badge and left out of every total; drafts and cancelled sessions appear nowhere. Ledger reports (waste, average-cost changes) filter `occurred_at` by Colombo calendar days (D-14). Stock and stock value are as of now, not the end of the range, and include archived ingredients that still hold stock (dashboard and report 5 agree; M10 QA D2). The cost-per-cookie report lists reversed items on their own badged rows (QA D3). "This month" on the dashboard is the whole calendar month. Estimated vs actual compares each item's last saved ESTIMATED snapshots (ingredients + oven share) with its actual total. A price change compares the unit price (price per pack ÷ pack size) with the previous purchase of the same purchase option that wasn't reversed, including purchases before the range ("per option over time"; M10 QA D1). Average-cost changes come from the ledger with a window function (tagged `$queryRaw`). A range given backwards is swapped; bad values mean all time. Reports read whole ranges without paging, so totals always cover every row. The phone quick action "Record bake" opens `/baking/new`. | The plan names the reports but not these definitions. Baking day is the business date of a session (D-14); keeping reversed rows visible but untotalled follows §6.3. |
| D-48 | 2026-10-19 | Supersedes D-29. The Content-Security-Policy is static (`next.config`): `default-src 'self'`, `script-src 'self' 'unsafe-inline'` (plus `'unsafe-eval'` only in `pnpm dev`), `style-src 'self' 'unsafe-inline'`, `connect-src`, `font-src`, `form-action`, `base-uri` `'self'`, `object-src 'none'`, `frame-ancestors 'none'`. No nonce. | Next's docs: nonces need every page rendered per request and are incompatible with the prerendered static shell (`cacheComponents`, D-15), whose inline bootstrap scripts can't carry one. The app renders no user-supplied HTML (React escapes text), and the policy still blocks scripts and connections to any other origin, plugins, framing and form/base hijacking (`tests/e2e/security-headers.spec.ts`). Revisit if user HTML is ever rendered. |
| D-49 | 2026-10-19 | Deployment (M12): the owner's existing OVH VPS (Ubuntu 24.04), shared with `lecturenoteai.space`, at `haru.lecturenoteai.space` for now. HARU runs in Docker Compose (`docker-compose.prod.yml`, project `haru-prod`): one image with the full dependency set (`Dockerfile`, so `prisma migrate deploy`, `admin:create` and `health` run in it), a `migrate` service before the app, the app published on `127.0.0.1:3000` only, PostgreSQL 16 with no published port, images bind-mounted from `~/HARU/storage`. The existing system Caddy serves it from its own file (`deploy/haru.caddy`, one `import` line in the Caddyfile; 3 MB body cap, HSTS). Backup/restore gain a Compose mode (`HARU_COMPOSE_FILE`: tools run in the `db` container over its socket, so the host needs no Node, client tools or database password); `scripts/offsite-backup.sh` copies each nightly backup to a private Cloudflare R2 bucket with rclone (7 days kept on the server, 35 off-site). `scripts/smoke.sh` checks the live site from outside. The image is built on the server (x86_64; the owner's Mac is arm64). | Cheapest reliable option the owner already pays for (hosting research 2026-10-19). Docker keeps HARU and its database apart from the lecture app; reusing its Caddy avoids a second process on 80/443. A full-dependency image is larger but keeps every operational command available without a second toolchain. |
| D-50 | 2026-10-19 | Own domain and a public coming-soon page (owner-approved 2026-10-19; the static `site/` folder with no scripts is superseded by D-59, a Next.js static export in `web/`). `haruinternational.com` serves the static `site/` folder (one page, 404, `robots.txt`, sitemap, `Bakery` structured data, Open Graph tags) from an `nginx:1.28.0-alpine` container on `127.0.0.1:3001` (bind mount, read-only); `www` redirects to it; the admin moves to `admin.haruinternational.com` (`BETTER_AUTH_URL`). Caddy gives the public site its own strict CSP (own files and Google Fonts only, no scripts) and the admin an `X-Robots-Tag: noindex`. Images are AI-generated in the owner's ChatGPT (originals kept outside the repo), compressed to WebP. The page has no ordering, prices, forms or contact links. | The owner wants the business found on Google, and the plan's v1 scope rules out a storefront, not an information page. A separate static site keeps the admin's security model unchanged (its only public route stays sign-in), needs no app code, and a subdomain keeps admin cookies off the public site. Static files in a container update with `git pull`, so the automatic deploy (no `sudo`) can update them. |
| D-51 | 2026-10-20 | Updates D-50's addresses (owner's decision 2026-10-20). The public site moves to `harucookies.com` (`www` redirects to it) and the admin to `admin.harucookies.com` (`BETTER_AUTH_URL`). `haruinternational.com`, `www.haruinternational.com` and `admin.haruinternational.com` stay registered and send every path to the same path on the new domain with a 301 (`deploy/haru.caddy`), and Search Console's *Change of Address* moves Google's entry. Nothing else in D-50 changes. | The domain now matches the brand people search for ("HARU Cookies"); "international" read as an import/export company. The site was only a day old, so very little search history was at stake, and the 301s carry it over. |
| D-52 | 2026-10-20 | Supersedes D-51's redirects (owner's decision 2026-10-20). `haruinternational.com` is managed separately by the owner and has no link to HARU Cookies: no redirect, no *Change of Address*, nothing of it in `deploy/haru.caddy`, and no mention in the site or docs outside this log. The owner removes its DNS records that point at the server or were set up for HARU (email routing, Search Console). | A redirect would tie the domain to HARU Cookies in Google and in visitors' minds, which a separate site there can't have. The old page was live for about a day, so `harucookies.com` loses almost nothing by starting fresh, and Google drops a domain that no longer resolves. |
| D-53 | 2026-10-20 | Automatic replies to `orders@harucookies.com` (owner's choice 2026-10-20) run as a Google Apps Script in the Gmail inbox that Cloudflare Email Routing forwards to (`deploy/gmail-auto-reply.gs`, `docs/DEPLOYMENT.md`), not in a Cloudflare Email Worker. It answers the `From` header once per thread from the `orders@` *Send mail as* alias, skips automated, bulk and own mail, answers an address at most once a day and at most 80 times a day. Cloudflare routing, DNS and the app are unchanged. | Gmail's vacation reply and filter templates answer the SRS envelope sender Cloudflare writes when forwarding. Cloudflare's docs say sending to arbitrary recipients needs Workers Paid and don't say whether an Email Worker's `reply()` is free; Apps Script on a free Gmail account is free (100 recipients a day). |
| D-54 | 2026-11-01 | New logo (owner, 2026-11-01): cream badge, chocolate wordmark, rose heart. The theme follows it (owner chose "deeper rose" primary): `--primary` `#C2416B`, `--brand` `#E76B8D`, cream background, chocolate text, biscuit accent; all tokens in §7.2. The focus ring now uses `--primary`, and `--brand` is decorative only. `pnpm icons` also regenerates the public site's logos and icons. Updates D-12. | The logo rose fails white text (3.05:1) and is under 3:1 on the cream background (2.87:1), so it cannot be a button, the ring or large text. `#C2416B` keeps its hue at 4.93:1. |
| D-55 | 2026-11-01 | The auto-reply's signature card is a set of images (`site/brand/email/card-*.png`, now `web/public/brand/email/card-*.png` (D-59), drawn by `scripts/email-signature.ts` in `pnpm icons`), one for the logo side and one linked image per contact row, laid out in a gapless table. Image URLs carry `?v=CARD_VERSION`. | Owner wants the card to look the same in light and dark mode. Gmail's dark mode recolours HTML backgrounds and text but not images, so an HTML card turned dark around a cream logo. Images keep the sticker look and the large logo; each row's alt text keeps the contact readable when images are off, and the plain-text reply lists them too. Gmail caches images by URL, hence the version. |
| D-56 | 2026-11-01 | UI refresh after the new logo (owner, 2026-11-01). (1) A second brand source, the cookie mark `public/brand/logo-mark.png`, is used wherever the logo is small or the name is printed beside it (favicons, app and manifest icons, sidebar, rail, drawer, top bar, print-sheet header, empty states, loading splash, public site footer); the full lettered logo stays on the login screen, the 404 page, the public site's hero and the email card. `<BrandLogo>` gets `variant="full|mark"`; manifest icons move to `public/brand/icon-192/512.png` (mark on cream); `logo-192.png` and the unused `logo-256.webp` are removed. (2) Palette "chocolate & rose" (owner's pick from two previewed options): primary buttons in the logo chocolate `#753418`, rose `#9A2E52`/`#B03A62` for links, the selected nav item and the focus ring, an oat neutral `#F6EEE5` for panels and a blush `#FCEBF0` for selection, replacing D-54's rose primary, pink panels and peach selection; destructive becomes a clear red `#B42318`. Values in §7.2; the public site uses the same values. Updates D-54. | The full logo's lettering is unreadable at 40 px and its artwork tiny, so small places showed a cream blob. The old theme mixed three clashing tints (peach selection, pink panels, magenta buttons). The logo itself is chocolate with a rose accent, so the UI now follows the same balance. All text pairs stay ≥ 4.5:1 and the ring and input borders ≥ 3:1 (`tests/unit/colour-tokens.qa2.test.ts`). |
| D-57 | 2026-11-01 | Two more brand sources (owner, 2026-11-01): the stacked logo `public/brand/logo-full.png` (cookie over large lettering, no badge) and the same on a cream disc `public/brand/logo-full-circle.png`. `<BrandLogo variant="stacked">` uses it on the login screen, 404 and loading splash at `xl` (160 px high, portrait); `size` now sets the height and the width follows each source's proportions, and the unused `2xl` size is removed. The login page is redesigned: the stacked logo over a white sign-in card on a soft cream-and-blush background (`bg-welcome`), with a short "Admins only" note instead of the repeated "HARU Cookies admin" line. The public site is redesigned (same text rules as D-50: no ordering, prices, forms, contact links or scripts): the stacked logo above the "Opening soon" pill, an arched photo with a "Home-baked · Small batch" sticker, flavour, gifting and promise sections, and a chocolate footer led by the disc badge overlapping the closing section (owner's pick from five previewed footers). `site/brand/mark.webp` is removed. Updates D-56. | The badge's lettering is small inside the circle, so the name was hard to read where the logo leads the page; the stacked logo is far more legible at the same height. On the dark footer the stacked logo's chocolate lettering would vanish, so the disc version is used there. The old login page repeated the name three times and looked unfinished. |
| D-58 | 2026-11-03 | A "connect" page on the public site, `https://harucookies.com/connect/` (`site/connect/`, moved to `web/app/connect/` by D-59; owner's request and design reviews 2026-11-03), for the QR code on the thank-you card. A hot pink header band with the logo on a cream tab hung from its top edge, so the logo keeps its own light ground and colours (chocolate HARU 8.73:1, COOKIES in `#BF3F69`, the logo rose one step deeper for text, 4.78:1 on cream; the raw rose fails at 2.87:1); band, tab and mark follow one size scale at phone, tablet and desktop, the tab always overhangs the band by the same rhythm, and below 1024 px the header narrows to the single centred column so the tab sits over the reel. Then the owner's HARU reel (`site/video/haru_main.mp4`, now `web/public/video/haru_main-hd.mp4`: the owner's 26 s, 574×816 clip cut before its "order now" end card (at 22.3 s), re-encoded with ffmpeg at 1.5× speed and given a 0.6 s crossfade from its last shot into its opening shot, so the loop is seamless; since 2026-11-03 rebuilt from the owner's own 720×1280 export (already at 1.5× and without the end card): cropped to the same framing, matched to the old clip (720×1024 from 210 px down), its fade in and out from black dropped (frames 10–433) so the loop never dips, crossfaded from a lossless master and encoded H.264 CRF 22 (`-preset veryslow -tune film`, VMAF 95.8 against the master, i.e. no visible loss; 30 fps, no audio track, 13.5 s, 3.4 MB, a new file name so the 7-day cache can't serve the old one), as the page can't set the playback speed without a script; the original is kept outside the repo. Muted, looping, inline, with a 12 KB poster shown while it loads; it plays under reduced motion too, D-60) in a large rounded frame on a soft blurred glow of the logo's rose and biscuit, a "Hello there, sweet friend!" greeting, Instagram as the one primary button, Facebook, WhatsApp and the website as link rows, call and email buttons, a "tag us" note, and the original site's footer (disc logo over a dark band). Header, page and footer share one container and gutter; from 1024 px the reel sits beside the content and is exactly as tall, and on short screens (phones held sideways) it shrinks to fit the screen height. It has its own stylesheet (`site/connect/connect.css`; since D-59 the one `web/app/globals.css`) and trials a palette for a later app-wide retheme: the original pink theme (hot pink `#D81B55` with white text 4.99:1, `#B0124A` pink text, wine `#3F1410` text, blush `#FDE4EA`/`#F9C3CC`) tied to the logo by its rose (decoration), chocolate (wordmark), biscuit and cream; the app keeps §7.2 until the owner approves. The public CSP gains `media-src 'self'` for the reel (`deploy/haru.caddy`, copied to the server by hand); still no scripts or forms. It is the one page allowed contact links (an exception to D-50; still no ordering or prices); the contacts match `deploy/gmail-auto-reply.gs`. Served as a folder, so the QR code should encode the address with the trailing slash. | A card customer has just received their cookies, so the page thanks them and makes following and messaging HARU one tap. Contact links are exactly what this page is for, and the plan's v1 scope excludes ordering, not contact details. Real footage of the cookies is more engaging than stills, and the portrait frame shows all of it, including the logo at the end. A folder index needs no nginx change. The owner wants to see the pinker palette on one page before retheming the app. |
| D-59 | 2026-11-03 | The public site moves from the hand-written `site/` folder to a separate small Next.js app in `web/` (owner's request 2026-11-03; supersedes D-50's "static site with no scripts"). Same pins as the admin (Next 16.4.2, React 19.3.1, TypeScript), built as a static export (`output: "export"`, `trailingSlash: true`, `images.unoptimized`) and still served as files by the `site` nginx container, now built from `web/Dockerfile` (node 22.20.0 builds the export, `nginx:1.28.0-alpine` serves `out/`; no bind mount of site files, `deploy/site.nginx.conf` caches mp4 7 days and `/_next/static/` 1 year immutable). `web/` has its own `package.json` and `pnpm-lock.yaml` and is not in the root pnpm workspace; `web/next.config.ts` pins `turbopack.root` and `outputFileTracingRoot` to `web/`. Files: `web/app/layout.tsx` (SVG sprite, skip link, `<Header/>`, `<main>` holding `<Reel/>` and the page, `<Footer/>`; Fredoka and Nunito through `next/font/google`, self-hosted at build time), `web/app/page.tsx` (home), `web/app/connect/page.tsx`, `web/app/not-found.tsx` (exported as `404.html`), `web/app/globals.css` (one stylesheet), `web/components/{Header,Reel,Footer,Icons}.tsx`, and `web/public/` with every asset at the same URL as before (`/images`, `/video`, `/brand` including `/brand/email/*` for the Gmail card, favicons, `robots.txt`, `sitemap.xml`; the header mark moves from `/connect/mark.webp` to `/brand/mark.webp`). The reel's markup is injected as static HTML, because React doesn't write the `muted` attribute in server-rendered HTML and phones won't autoplay without it. The home page keeps its coming-soon content (pill, headline, lede, two in-page buttons, flavours, gift boxes, promises, closing note, disc-logo footer) in the /connect/ theme: the shared pink band header with the cream logo tab, D-58's trial pink palette, and the shared reel in place of the arched photo (the "Home-baked · Small batch · Sri Lanka" sticker on the home page only); the stacked hero logo is dropped. From 1024 px the reel sits left and the content right on both pages, the heading and lede at the top in the same place (the home page's opening-soon pill sits under its lede); on phones both pages show the reel first (owner's review 2026-11-03). The closing note gains a "Contact Us" button to /connect/, connect's "Visit our website" links to `/` in-app, and the footer line follows the page. Still no ordering, prices or forms; /connect/ stays the one page with contact links (D-58). Public CSP (`deploy/haru.caddy`, copied to the server by hand): `default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self'; media-src 'self'; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`, with Google Fonts removed. Commands: `pnpm site:install`, `site:dev`, `site:build`, `site:serve`, `test:site` (Playwright, `playwright.site.config.ts`, `tests/e2e-site/`); `pnpm verify` ends with `pnpm site:build`, and CI runs `pnpm site:install` first. | The owner wants the reel to keep playing, not reload, when moving between `/` and `/connect/`. Without JavaScript every link reloads the page; in Next the root layout stays mounted across client-side navigation, so the `<video>` keeps playing, and React's `<ViewTransition update="auto">` glides the reel where its size or position differs. Without JavaScript the links still work as full page loads. Next because the admin already uses it. A separate app, not part of the admin, keeps the admin's model (every route behind `requireAdmin()`, its own CSP, `noindex`) unchanged, needs no new server process or database (nginx still serves files), and gives a later storefront a natural home (the export can become a running Next server; ordering and payments stay out of v1). Outside the root workspace because Turbopack otherwise compiles the admin's `src/proxy.ts` into it. `'unsafe-inline'` scripts for Next's inline bootstrap and page-data scripts in a prerendered export (as for the admin, D-48), `'unsafe-inline'` styles for React's `view-transition-name` style attributes and `next/font`, `connect-src 'self'` for the page-data (`.txt`) fetches on navigation; the site still has no forms, cookies or user input. |
| D-60 | 2026-11-03 | The public site's pinks all come from the logo (owner's choice of five previews, "Logo Rose"): the header band is the logo rose `#E76B8D` (`--rose`) with wine `#3F1410` text (5.22:1; white on it fails at 3.05:1); buttons, the lead link row and pink words use the logo's COOKIES rose `#BF3F69` (`--pink`, white text 5.08:1, 4.78:1 on cream), hover and pink text `#A63A5C` (5.84:1 on cream); the blush tints are the logo rose on cream (`--blush` `#FBE2DE` 15%, `--blush-deep` `#F6C6CB` 35%); `theme-color` follows the band. Replaces D-58's hot pink `#D81B55`/`#B8164A`/`#B0124A` and blush `#FDE4EA`/`#F9C3CC`. The admin app keeps §7.2. Same review: the home hero follows /connect/'s layout (heading and lede in the same place, the opening-soon pill under the lede), /connect/'s lede is two lines from tablet up, the closing button reads "Contact Us", and the reel is rebuilt from the owner's own HD export (D-58). Large screens (owner's review): the stylesheet is in rem and the root size is `max(100%, min(1vw, 1.75vh))`, so up to a 1600×900-sized window it is the reader's text size and beyond it the whole layout grows with the window (1920 ≈ 1.2×, 2560 ≈ 1.6×, 4K ≈ 2.4×) instead of a fixed 1120 px island; from 1024 px the reel is never taller than the screen below the header (1366×768 laptops) and its column is only as wide as the reel, so the content sits beside it; short pages still fill the screen (footer at the bottom, cream canvas). The reel gains a pause/play button (a 44 px disc in its corner, shown once scripts run): an endlessly looping video needs a way to pause it (WCAG 2.2.2), and it is the way to start the video where a phone won't autoplay it (iPhone Low Power Mode; the owner's phones showed it still). Owner decision 2026-11-03: the reel autoplays everywhere, including with the OS Reduce Motion setting and without scripts (the still is no longer shown), because it is a silent, slow, ambient product loop with a visible pause button (WCAG 2.2.2 met); autoplay retries once the video can play and when the tab is visible, never overriding a pause, and where a browser still blocks autoplay (iPhone Low Power Mode, data savers) the visitor's first tap, click or key press starts it. The HD reel is H.264 High level 4.0 (veryslow had raised it to 5.0, which some phones refuse). | The hot pink is a cool raspberry, bluer and louder than the logo's warm rose, so it clashed with the logo. Brand-colour research favours colours that fit the brand and stay consistent with the logo, softer warm tones read as warm and sincere rather than exciting, and large areas look more saturated than swatches, so the band takes the lighter logo rose and the deeper rose is kept for small accents. |
| D-61 | 2026-12-06 | The repo becomes a pnpm workspace (owner's request): `apps/admin` (this app), `apps/web` (the public site), `packages/db` (the one Prisma schema, migrations and client, `@haru/db`) and `packages/domain` (Decimal, LKR money, `ActionResult`, `DomainError`, `@haru/domain`). Every dependency version is pinned once in the `catalog:` of `pnpm-workspace.yaml`. One root `.env`, one ESLint and Prettier config, `pnpm verify` runs everything. `IMAGE_STORAGE_DIR` is relative to the repo root (`lib/repo-root.ts`), as in `scripts/backup.sh`. Deployment scripts stay at the root (`scripts/deploy.sh` is the deploy key's forced command). | Ordering and payments are coming to the public site and need the same database, schema and money rules as the admin. One repo with shared packages keeps them identical; two apps keep the public, unauthenticated code apart from the admin. Details and reasons: `STRUCTURE_AND_STACK.md`. |
| D-62 | 2026-12-06 | The public site is no longer a static export: `apps/web` runs `next start` in its own container (`site`, still `127.0.0.1:3001`), with `cacheComponents`, the same database and the cookie images read-only. Pages without data are still prerendered. Its security headers (CSP etc.) move from Caddy into the app (`apps/web/src/lib/security-headers.ts`, `form-action 'self'` so order forms can post); Caddy keeps HSTS and a 1 MB body limit. A sample feature `cookies` (`/cookies/`) shows the layers on live data. | A static export can't take orders or payments. Headers in the app are versioned and tested with the code that needs them (the admin already works this way). |
| D-63 | 2026-12-06 | `HARU_Admin_System_Plan.md` and `docs/IMPLEMENTATION_PLAN.md` are retired. The admin's business requirements are now §0 of this document; the public site's requirements and plan will be written by the person building it (`STRUCTURE_AND_STACK.md`, "Planning your work"). | v1 is finished, and the old plan's "storefront and payments out of scope" would contradict the new work. |

## 11. Open questions and risks

Non-blocking. Each has a default that is applied unless the owner says otherwise.

1. **Oven minutes when the oven is shared with non-cookie baking**: v1 assumes all session oven time belongs to the cookies in that session.
2. **Ingredient categories**: the initial enum is in §5.2. Changing it is a small migration.
3. **Cookie images**: stored on local disk (D-43), read by both apps (the public site read-only, D-62). Revisit the storage (e.g. object storage) if the site moves off the single server; the backup covers the folder.
4. **Expected yield vs produced**: reports show the variance (produced vs `expected_yield × factor`). No business rule depends on it.
5. **Risk: Prisma `Decimal` serialization.** Passing `Decimal` to client components throws, so query mappers must convert to strings. Mitigated: every `inventory/queries.ts` mapper returns strings, and an integration test checks that query results survive a JSON round trip unchanged.
6. **Risk: library version drift.** Next.js, Prisma and Better Auth APIs change. Versions are exact (no ranges), pinned once in the `catalog:` of `pnpm-workspace.yaml` (D-61), and recorded here. Pinned at M0 (2026-10-18), on Node 22 (`.nvmrc`), pnpm 11.10, PostgreSQL 16 (Docker `postgres:16-alpine`):
   next 16.4.2 · react / react-dom 19.3.1 · typescript 6.0.3 · prisma / @prisma/client / @prisma/adapter-pg 7.10.1 · zod 4.6.7 · tailwindcss 4.3.3 · shadcn 4.22.0 (radix-nova) · radix-ui 1.8.1 · lucide-react 1.58.0 · react-hook-form 7.90.0 · @hookform/resolvers 5.9.1 · vitest 5.0.5 · @playwright/test 1.64.1 · @axe-core/playwright 4.14.0 · eslint 9.39.5 · typescript-eslint 8.71.2 · prettier 3.9.10 · sharp 0.35.5. Added in M1: better-auth 1.7.10. Added in M2: decimal.js 10.6.0 (the version Prisma 7.10 already ships), fast-check 4.10.2 (dev).
7. **Risk: open dev-dependency advisory.** `braces@3.0.3` (GHSA-vfj7-8cjw-p6xm, high, DoS) comes in through `eslint-config-next` and `shadcn`. It's dev-only, and no patched version is published yet. Re-check with `pnpm audit` and add an override once 3.0.4 exists.
8. **Bundled Next.js docs.** Next 16.4 ships its docs in `node_modules/next/dist/docs/`, and `AGENTS.md` (written by `next dev`) points agents to them. Read them before using a Next API, because several changed in 16.x (`proxy.ts`, `error.tsx` receives `retry` not `reset`, `next/image` `preload` replaces `priority`, `LayoutProps` types from `next typegen`).
