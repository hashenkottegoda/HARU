# HARU Admin: Implementation Plan

> Status: **approved 2026-10-18. M0 done (`9178a59`, re-verified). M1 done (`5b1d085`). M2, M3 and M4 done 2026-10-18 (`71ba7e6`…`512f575`). M5 and M6 done 2026-10-18 (QA'd, verified; checkpoint C1 passed; `69f6b67`…`c0a8af0`). M7 and M8 done 2026-10-19 (QA'd, verified; checkpoint C2 passed). M9 and M10 done 2026-10-19 (one round, combined QA; `7814518`…`b696c5f`). M11 done 2026-10-19 (QA'd, verified; checkpoint C3 passed). v1 is release-ready short of hosting. M12 done 2026-10-19: v1 is live at https://admin.harucookies.com on the owner's OVH VPS (`docs/DEPLOYMENT.md`; first served at haru.lecturenoteai.space, moved per D-50). Next: M13 production hardening (proposed; open gaps and accepted limits in `docs/OPERATIONS.md` §8).** See "Progress log" at the end.

> **Testing rule (owner-approved 2026-10-18, revised 2026-10-19):** each milestone is one delivery round with targeted tests (unit, integration, new/changed e2e specs at 360 and 1280). Each milestone ends with `pnpm verify` and one independent QA pass (full for M8, one combined pass for M9 + M10, with C3 for M11); after QA fixes only the affected tests re-run. The full e2e suite (`pnpm test:e2e`, 4 widths) runs only at checkpoints: C1 after M6 (passed 2026-10-18), C2 after M8 (+ the one security review; passed 2026-10-19), C3 at M11 (passed 2026-10-19). Progress: one short entry per milestone.
> Work on one milestone at a time, in order. A milestone is done only when every acceptance criterion is met, its tests exist and pass, and `pnpm verify` (+ `pnpm test:e2e` for UI milestones) has been run with the output seen. Mark a milestone done here with the date and the commit hash.
>
> References: business rules → `HARU_Admin_System_Plan.md` (the plan), design → `docs/ARCHITECTURE.md` (ARCH).

Plan §12 development order → milestones:

| Plan step | Milestones |
|---|---|
| 1. Schema, auth, responsive layout | M0, M1 |
| 2. Ingredients, purchases, stock | M2, M3, M4 |
| 3. Cookie & recipe manager | M5 |
| 4. Recipe calculator | M6 |
| 5. Baking + inventory deductions | M7, M8 |
| 6. Costing reports, validation, testing | M9, M10, M11 |
| 7. Hosting/deployment | M12 (owner chose OVH, 2026-10-19) |

Every milestone also needs:
- **Definition of done (shared):** no TypeScript errors, no lint errors, no `any` without a comment, no hex colours in components, no new axe serious/critical violations, no horizontal overflow at 360/768/1280/1920 on pages touched, `docs/` updated if a decision changed (ARCH §10).

---

## M0: Scaffold, tooling and brand foundation

> **Done 2026-10-18, commit `9178a59`.** Every acceptance criterion and required test is met. The clean-clone criterion was confirmed with a real `git clone` of `9178a59`. Fixes from the independent re-verification are on top of that commit (see the progress log).

**Goal:** an empty but fully verified project skeleton. No business features.

Tasks
- `create-next-app` (App Router, TS, ESLint, Tailwind v4, `src/`, pnpm). Pin exact versions and record them in ARCH §11.
- `tsconfig`: `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`. Path alias `@/*`.
- ESLint: `typescript-eslint` strict, plus rules banning `$queryRawUnsafe`/`$executeRawUnsafe`, hex colour literals in `src/**/*.tsx`, Prisma imports outside `queries.ts`/`service.ts`/`lib/db.ts`/`prisma/`/`scripts/`/`tests/`, and `parseFloat`/`Number(` in `*.calc.ts`. Prettier + tailwind plugin.
- shadcn/ui init. Map tokens from ARCH §7.2 in `globals.css` (`@theme inline`). Set button/input heights to 44 px.
- Fonts (Fredoka + Nunito). Check that `tabular-nums` works with Nunito and record the result.
- Move `logo.png` → `public/brand/logo.png`. `scripts/generate-icons.ts` (sharp) creates icon.png, apple-icon.png, favicon.ico, logo-192/512.png and logo-256.webp. `src/components/brand/BrandLogo.tsx`.
- Docker Compose with Postgres 16 (`haru` + `haru_test` DBs via an init script). Prisma init, `lib/db.ts` singleton, `lib/env.ts` (Zod).
- Vitest with `unit` and `integration` projects. Playwright with 4 viewport projects + axe helper + `expectNoHorizontalOverflow(page)` helper.
- `package.json` scripts exactly as listed in `CLAUDE.md` (`dev`, `db:up`, `db:migrate`, `db:seed`, `lint`, `typecheck`, `test`, `test:integration`, `test:e2e`, `verify`, plus `icons`).
- `.env.example`, `.gitignore`, `.nvmrc`, `engines`.
- Placeholder home page showing `<BrandLogo>` and "HARU Admin" (removed in M1).

Acceptance criteria
- `pnpm install && pnpm db:up && pnpm verify` succeeds on a clean clone.
- `pnpm test:e2e` runs at all 4 widths: the placeholder page has no overflow and no axe violations.
- Favicon and apple-touch icon are served and come from the logo.
- Adding a hex colour to a `.tsx` file fails `pnpm lint` (checked once by hand, noted in the PR).

Required tests
- Unit: `BrandLogo` renders `alt="HARU Cookies"` (and `alt=""` when `decorative`).
- Unit: `env.ts` rejects a missing `DATABASE_URL`.
- Integration: smoke test connects to `haru_test` and refuses to run against a DB whose name doesn't end in `_test`.
- E2E: placeholder page overflow + axe at 4 widths.

---

## M1: Authentication, authorization and app shell

> **Done 2026-10-18 (verified, uncommitted at the time of writing).** Every acceptance criterion and required test is met, except "new sessions use the new oven rate", which the plan verifies in M7. The shell was pulled forward with M0. Deviations: auth and settings share one migration, `init_auth_settings` (D-28), and login posts to Better Auth's HTTP endpoint rather than a Server Action (D-24). See the progress log.

**Goal:** admins can sign in, and every page and action is protected. A responsive shell with navigation exists.

Tasks
- Better Auth (email/password, `disableSignUp`, Prisma adapter, DB rate limit). Prisma models `User`, auth tables. Migration `init_auth`.
- `scripts/create-admin.ts` (prompts for name, email and password with no echo; enforces ≥ 12 chars). Pnpm script `admin:create`.
- `lib/auth/guard.ts`: `requireAdmin()` and `getAdmin()`. `proxy.ts` redirects signed-out users to `/login`.
- `/login` page: centred `<BrandLogo size="xl">`, email/password form (RHF + Zod), generic error message ("Email or password is incorrect"), loading state.
- `(admin)/layout.tsx` shell: sidebar (lg+), icon rail (md), top bar + Sheet drawer + bottom quick-action bar (< md), skip link, user menu with sign-out.
- Empty pages for Dashboard, Inventory, Recipes, Calculator, Baking, Reports and Settings, each calling `requireAdmin()`.
- `not-found.tsx` and `loading.tsx` with the logo.
- `settings` table + migration. Seed `oven_rate_lkr_per_hour = 150.0000`. Settings page shows the oven rate, editable (Zod: > 0, ≤ 100000, 2 dp).
- `lib/action-result.ts`.

Acceptance criteria
- Signed-out visits to any `(admin)` URL redirect to `/login`. Calling any Server Action without a session returns/throws unauthorized, **even if the proxy is bypassed** (tested by calling the action directly).
- A wrong password shows a generic error. Repeated failures are rate limited.
- No sign-up route or form exists.
- Shell navigation works with keyboard only, and the drawer traps focus and closes on Escape.
- No overflow or axe violations on login, shell and 404 at 4 widths.
- The oven rate can be changed. The new value is used by **new** sessions only (verified in M7).

Required tests
- Integration: `requireAdmin` with no session, a valid session and a disabled user. Every exported action rejects unauthenticated calls (table-driven; the list grows with each milestone).
- Integration: settings update validates and persists. The audit `updated_by_id` is set.
- E2E: login → dashboard → logout. Deep link while signed out → login → back to the deep link. Mobile drawer navigation at 360.
- E2E: overflow + axe for login, shell, 404 at 4 widths.

---

## M2: Domain kernel (pure maths, test-first)

> **Done 2026-10-18, commit `71ba7e6`.** All golden examples G-01…G-15 pass with literal values. Coverage of `lib/**` and `**/*.calc.ts`: 100 % lines, 97.68 % branches (thresholds enforced in `pnpm test`, D-32). The recipe, scaling and baking calc functions exist as pure functions only; their features start in M5–M8.

**Goal:** all money, unit and costing maths exists as pure, fully tested functions before any UI uses them.

Tasks
- `lib/decimal.ts` (config, `parseDecimal(string)` with regex/range, `toDbString`), `lib/money.ts` (`formatLKR`, `roundMoney`), `lib/units.ts` (base units, kg/L input conversion, `formatQty`, `doughGrams`).
- `features/inventory/stock.calc.ts`: `applyIncoming` (WAC), `applyOutgoing`, `estimateUnitCost` (ARCH §4.3–4.6).
- `features/recipes/recipe.calc.ts`: `estimatedDough`, `baseDough`, `recipeCost`, `suggestedYield` (§4.7).
- `features/calculator/scale.calc.ts`: `scaleRecipe` with display/cost qty for pieces and stock warnings (§4.8).
- `features/baking/session.calc.ts`: `ovenCost`, `allocateOven` (largest remainder), `itemCosts`, `sessionTotals`, `consumptionForItem` (§4.9).
- `tests/helpers/golden.ts` with every golden example from ARCH §8.2.

Acceptance criteria
- Every golden example G-01 … G-15 is a passing test whose expected values are written literally.
- Coverage ≥ 95 % lines/branches on `lib/**` and `**/*.calc.ts`.
- No `number` arithmetic on money/quantities (lint rule from M0 passes. Review confirms `Decimal` only).

Required tests
- Unit: golden examples. Property-style tests (Vitest + `fast-check`): oven allocation always sums exactly to the oven cost, WAC lies between the old WAC and the purchase unit cost, scaling by factor 1 returns the original quantities, `cost_qty ≥ display_qty` and `cost_qty − display_qty < 1` for pieces.
- Unit: `parseDecimal` rejects `"1e5"`, `"NaN"`, `"-0.1"` where non-negative, and > 4 dp where not allowed.

---

## M3: Ingredients and purchase options

> **Done 2026-10-18 (commits `b0f2ee4`…`512f575`), together with M4.** The base-unit lock needs the M4 ledger, so both milestones were built and verified together, each with its own migration. Deviations: D-31 (name key), D-34 (extra inventory rules), D-35 (404s).

**Goal:** manage ingredient definitions and their saved pack sizes.

Tasks
- Migration `ingredients_and_purchase_options` (ARCH §5.2 + CHECKs).
- Inventory list (`ResponsiveTable`: name, category, stock, value, low-stock badge with text + icon), search, category filter, show archived.
- Create/edit ingredient form: name, category, base unit (locked after the first movement), grams per unit (hidden and fixed at 1 for g, default 1 for ml, required for piece with an "e.g. egg ≈ 50 g" hint), low-stock threshold, supplier, notes.
- Purchase options sub-form: add/edit/archive pack sizes with kg/L input helpers and the latest price.
- Archive ingredient (no hard delete once referenced).
- Stock is shown read-only (0 for new ingredients). Opening stock arrives in M4 together with the ledger, because stock never changes without a movement.

Acceptance criteria
- Duplicate names (case-insensitive) are rejected with a field error.
- A piece ingredient can't be saved without grams per unit. A g ingredient ignores any submitted value.
- The base unit can't be changed once movements exist (server-enforced).
- The list becomes cards at 360 and a table at 1280, with no overflow.

Required tests
- Unit: Zod schemas (unit-dependent rules, kg→g conversion).
- Integration: create/update/archive. Uniqueness. Base-unit lock. Unauthenticated rejection.
- E2E: create "Butter" (g) with 2 options and "Eggs" (piece, 50 g). Edit the threshold. Mobile + desktop.

---

## M4: Purchases, stock ledger, adjustments and waste

> **Done 2026-10-18 (commits `b0f2ee4`…`512f575`).** Adjustments, waste and opening stock are one page, not dialogs (D-34). Costs for incoming stock are entered per kg / L / piece (D-33). `consumeStock` and `reverseMovements` exist for M8 and are integration-tested.

**Goal:** accurate stock with weighted-average cost and a full audit ledger.

Tasks
- Migration `stock_ledger` (`ingredient_purchases`, `stock_movements`, append-only trigger, CHECKs, indexes).
- `inventory/service.ts`: `recordPurchase`, `recordAdjustment` (in/out with reason), `recordWaste`, `postOpeningStock`, `consumeStock(tx, …)` and `reverseMovements(tx, …)` (exported for baking), `reversePurchase`. All of them lock ingredients, use the M2 calc functions and write snapshots.
- Purchase form: choose ingredient → saved pack size (or "new size" + "save as option") → packs → price per pack pre-filled from the latest price. If the price differs, an inline "Price changed from Rs. X to Rs. Y" confirmation checkbox is required. Live preview of the new stock and WAC (client calc, server recomputes). Idempotency key.
- Ingredient detail page: current stock, WAC, value, options, purchase history (price history), movement ledger (paginated, filters by type/date).
- "Set opening stock" action for ingredients with no movements yet (qty + unit cost → `OPENING` movement).
- Adjust stock / record waste dialogs (reason required. Positive adjustments ask for a unit cost, default WAC).
- Low-stock flag on the list.

Acceptance criteria
- Each stock change writes exactly one movement per ingredient in the same transaction as the `ingredients` update.
- Golden WAC example G-04/G-05 reproduced end-to-end through the UI.
- A price change updates `purchase_options.latest_price` only when confirmed. The historical purchase keeps its own price and pack size.
- Waste/adjust-out beyond stock is rejected with a clear message. Stock never goes negative.
- Double-clicking "Save purchase" creates one purchase.
- Ledger replay invariant holds for every ingredient after the test suite.

Required tests
- Integration: all ARCH §8.3 purchase/ledger tests (transaction rollback, 10 concurrent purchases, trigger blocks UPDATE/DELETE, replay invariant, idempotency key, reverse purchase rules).
- E2E: record a purchase with a price change at 360 and 1280, see updated stock/WAC and the ledger row, then record waste.

---

## M5: Cookie types and versioned recipes

> **Done 2026-10-18.** T5.1 schema done 2026-10-18: migration `recipes_and_versions` with CHECKs and immutability triggers (D-37), 18 integration tests in `tests/integration/recipes/schema.test.ts`. T5.2 done 2026-10-18: `recipes/schemas.ts`, `recipes/service.ts` (`createCookieType`, `saveRecipeVersion`), migration `recipe_version_idempotency_key` (D-38), the recipe base-unit lock in `inventory/service.updateIngredient`; tests `schemas.test.ts` (18) and `tests/integration/recipes/versions.test.ts` (17). Independent QA of T5.1 + T5.2 (`*.qa5.test.ts`: 67 unit, 29 integration) found D1 (medium: lines could be added to a saved version), D2 (a key from another form answered with that form's result), D3 (a base dough weight of 0 could be saved) and D4 (the DB unit lock could be raced when bypassing the service). All fixed with tests (migration `recipe_integrity_fixes`, `FORM_REUSED`, `NO_DOUGH_WEIGHT`). T5.1's line tests now save lines with their version, and its "estimate 0 without a measured weight" test now expects a rejection. Verified with `pnpm verify` (716 unit, 296 integration, build); committed `c8a377e`…`bf517fb`. T5.3 done 2026-10-18: `updateCookieType` (rename/description, case-insensitive unique name), `setCookieTypeArchived` (an archived type refuses new versions), `setRecipeVersionArchived` (locks the cookie-type row like a save; the current version is refused with `CURRENT_VERSION`; a repeat keeps the first archive time) and their Zod schemas; tests `tests/integration/recipes/archive.test.ts` (10) and 3 schema unit tests. T5.4 done 2026-10-18: `recipes/queries.ts` (`listCookieTypes`, `getCookieType`, `getRecipeVersion`: line, recipe, per-gram and per-cookie costs as strings, with the cost source and a completeness flag, D-39), `inventory/queries.ts` (`estimateUnitCosts`, `listRecipeFormIngredients`), `recipeCostSource` in `recipe.calc.ts`, `recipes/actions.ts` (5 actions, added to the authz table), and `validationFailed` keeping nested field paths; tests `tests/integration/recipes/queries.test.ts` (11) plus unit tests. T5.5 done 2026-10-18: `/recipes` (cards with current version, cost per cookie and cost-source badge; "show archived"), `/recipes/[id]` (estimated cost summary, measured/estimated dough label, missing-price warning, edit details, archive/restore) and `/recipes/[id]/edit` (name, description); `FormAlert`, `ArchiveButton` and `ArchivedBadge` moved to `src/components` so recipes can share them; recipe ids added to `route-ids`; e2e `tests/e2e/recipes.spec.ts` (3 tests × 4 viewports, axe + overflow). The create page moved to T5.6, because a cookie type can only be created with its first recipe lines. T5.6 done 2026-10-18: `RecipeForm` (search + pick + add ingredient lines, quantity with g/kg, ml/L or pieces, per-line notes and remove; cookie weight; expected yield pre-filled from the suggested yield on create, with a "Use N" hint; optional measured dough with the live estimate; line errors keyed `lines.i.*`), `/recipes/new` and `/recipes/[id]/versions/new` (starts from the current version, flags lines whose ingredient was archived since), "New cookie type" and "Edit recipe" entry points, a "saved as version n" status; e2e journey (create with eggs, fractional eggs refused, version 2 saved, version 1 unchanged in the DB) in `tests/e2e/recipes.spec.ts`. T5.7 done 2026-10-18: `RecipeCostPanel` + `liveEstimate` (estimated dough, base dough with measured/estimate label, recipe cost, cost per gram, cost per cookie, cost-source badge, incomplete-price warning; beside the form from 1024 px, before Save on smaller screens) and a per-line cost or "No price" warning in the editor, using the same `recipe.calc` functions as the server; unit tests `RecipeCostPanel.test.tsx` (G-10 costed: Rs. 590 over 651.5 g, Rs. 45.28 per 50 g cookie; unpriced line; measured weight; unparsed quantity) and panel checks in the e2e journey. T5.8 done 2026-10-18: version history on the cookie type page (newest first, current/archived badges, archive/restore for non-current versions), read-only `/recipes/[id]/versions/[versionId]` (dough and yield, lines with today's costs and "No price", totals, notes; 404 for a version of another cookie type), shared `Stat`; the e2e journey now creates Classic Chocolate Chip with eggs, edits to v2, views v1 unchanged and archives it (4 viewports, axe + overflow). Independent M5 QA of T5.3–T5.8 (`recipes.qa5b.test.ts`: 12 integration, `qa5-recipes.spec.ts`: 9 e2e × 4 viewports) passed all five acceptance criteria and found D1 (medium: the editor overflowed at 360–1280 px with a long unbroken ingredient name), D2 (medium: focus fell to <body> after removing a line), D3 (medium: a line's ingredient error wasn't linked to a control), D4 (low: the live panel and the version page could differ by Rs. 0.01, from rounding unit costs to 8 dp and money to 4 dp before display) and D5 (low: a failed submit focused the first field instead of the error summary). All fixed: form labels wrap, focus moves to the ingredient search, the ingredient message is in the quantity field's `aria-describedby`, recipe costs leave queries unrounded (rounded once at display; D-39), and the recipe forms set `shouldFocusError: false`. Verified after the fixes: `pnpm verify` (745 unit, 344 integration, build) and e2e `recipes`, `qa5-recipes`, `inventory`, `pages`, `settings` specs (4 viewports). Not committed yet.
>
> Task slices (each verified with targeted tests; `pnpm verify` + QA at the end of M5):
> T5.1 schema ✅ · T5.2 ✅ Zod schemas + `createCookieType` / `saveRecipeVersion` (n+1, recipe row lock, whole pieces, no archived ingredients, `estimated_dough_g` snapshot; inventory's base-unit check also refuses ingredients used by recipes) · T5.3 ✅ rename/describe, archive version (not current), archive cookie type · T5.4 ✅ queries (cost/cookie + source, strings) + actions + authz table · T5.5 ✅ list + cookie type page + edit details · T5.6 ✅ recipe editor lines (create page + new version page) · T5.7 ✅ live cost panel (G-10) · T5.8 ✅ version history, view, archive + e2e journey.

**Goal:** cookie types with standard recipes, versioning and estimated costs.

Tasks
- Migration `recipes_and_versions`.
- Cookie type list (cards with name, current version, cost/cookie, cost source badge).
- Create/edit cookie type (name, description). Recipe editor: ingredient lines (searchable picker, qty in the base unit with kg/L helpers, whole numbers for pieces), standard raw cookie weight, expected yield (pre-filled with the suggested yield), measured dough weight (optional, "skip: use estimate"), notes.
- Live panel: estimated dough, base dough used (measured/estimate label), recipe cost, cost per gram, cost per cookie, with a "no price" warning per line.
- Save = new version. Version history list with read-only view of any version, plus "archive version" (not the current one).

Acceptance criteria
- Editing any versioned field creates version n+1. Version n is byte-for-byte unchanged.
- The dough estimate uses `grams_per_unit` (G-10 reproduced in the UI).
- Without a measured weight, the base dough = estimate, and this is labelled.
- Fractional piece quantities in a standard recipe are rejected.
- Archived ingredients can't be added to new versions but remain shown in old ones.

Required tests
- Unit: recipe Zod schemas.
- Integration: versioning (edit → new version, old untouched), `current_version_id` update, archive rules, cost uses `estimateUnitCost` with the source.
- E2E: create "Classic Chocolate Chip" with eggs, then edit to v2, then view v1. Mobile + desktop.

---

## M6: Custom recipe calculator

> **Done 2026-10-18.** T6.1 done 2026-10-18: `/calculator` (choose cookie type and unarchived version, default current; cookies and raw weight per cookie, defaulting to the recipe's yield and standard weight; live results with the shared `scaleRecipe`/`stockShortages`: total dough, factor, ingredient table with "costed as N" for pieces, unit and line cost or "No price", ingredient cost, cost per cookie, cost source, "short by X" warnings; the URL keeps type, version, cookies and weight), `calculator/queries.ts` (`getCalculatorData`), `calculator/schemas.ts`, `inventory/queries.stockLevels`; `CostSourceBadge` moved to `src/components/data`. Tests: `calculator/schemas.test.ts`, `tests/integration/calculator/queries.test.ts` (5, incl. no movements), e2e `tests/e2e/calculator.spec.ts` (G-01/G-02/G-03 in the UI, movement count unchanged, reload keeps the numbers; 4 widths, axe + overflow). T6.2 done 2026-10-18: migration `recipe_calculations_and_cost_snapshots` (models `RecipeCalculation`, `CostSnapshot`, enums `CostKind`, `CostComponent`; CHECKs, immutable calculation, append-only snapshots written only with their calculation, D-40); 18 integration tests in `tests/integration/calculator/schema.test.ts`; full integration suite passed (367). T6.3 done 2026-10-18: `saveCalculationSchema` (inputs + optional name + form key only), `calculator/service.saveCalculation` (reads the version through `recipes/queries`, refuses archived versions/types, scales with `scaleRecipe` at today's estimate unit costs, stores the line snapshot as exact strings, rounds only the persisted totals, one ESTIMATED INGREDIENT snapshot with `meta.complete`; replay by key, `FORM_REUSED`, race-safe), `calculator/actions.saveCalculation` (added to the authz table), `SaveCalculationForm` under the results. Tests: `tests/integration/calculator/save.test.ts` (8: G-02/G-03 recomputed, incomplete prices, unchanged after price changes, replay/double submit/FORM_REUSED, archived/unknown, no movements, tampered totals ignored, validation and no session), the e2e journey saves through the UI. T6.4 done 2026-10-18: `/calculator/saved` (newest first: name, cookie type and version, date, cookies × weight, cost per cookie with an incomplete-price marker; "show archived"), `/calculator/[id]` (the snapshot exactly as saved, read-only; "Recalculate with current prices" opens the calculator with the same type, version, cookies and weight, falling back to the current version when that one is archived; archive/restore), `listCalculations`/`getCalculation` (the line snapshot parsed with Zod), `setCalculationArchived` + `archiveCalculation` action (authz table), "Saved calculations" and "View it" links, the scaled-lines table shared by the live and saved views (`ScaledLinesTable`), `/calculator/[id]` ids in `route-ids`. Tests: `tests/integration/calculator/saved.test.ts` (5: G-02/G-03 view unchanged after price changes, incomplete/archived-version flags, list order and archived filter, first archive time kept, action + no session), a second e2e journey (save → view → recalculate → saved list → archive; 4 widths, axe + overflow). T6.5 done 2026-10-18: `/calculator/print?type=&version=&cookies=&weight=[&costs=1]` (temporary sheet recomputed on the server from the Zod-validated URL, `getTemporarySheet`) and `/calculator/[id]/print[?costs=1]` (saved snapshot, `sheetFromCalculation`); `PrintSheet` (logo header, cookie type and version, cookies × weight, total dough, ingredient table with "use N" for pieces, optional cost section, off by default) and `SheetActions` (Print; Share via the Web Share API, else "Copy as text"); "Print or share" links from the calculator and the saved view; the app shell is `print:hidden` and `@page` is A4. Tests: `PrintSheet.test.tsx` (text and cost toggle), `getTemporarySheet` and `sheetFromCalculation` integration tests, e2e print journey (costs off by default and toggled, print media hides the shell, no overflow at A4 width and at 360 px, axe). T6.6 done 2026-10-18: optional "Expected oven time (minutes)" (0–1440, empty = none) in the calculator, URL (`oven`), save, saved view, recalculate link and sheets; costed at the current oven rate with `estimatedTotal` (one type takes all of it), saved as an ESTIMATED OVEN snapshot, `cost_per_cookie` = estimated total per cookie (D-41); `ovenCost` moved to `calculator/scale.calc.ts`. Tests: golden `estimatedTotal` (G-09: 45 min × Rs. 150 = Rs. 112.50; Rs. 463.50 / 12 = Rs. 38.625), schema, sheet text, integration (snapshot components, 0 minutes, empty, FORM_REUSED, unchanged after a rate change, temporary sheet), e2e (oven estimate shown, saved, recalculated). Independent M6 QA (`schemas.qa6.test.ts`: 54 unit, `calculator.qa6.test.ts`: 16 integration, `qa6-calculator.spec.ts`: 8 e2e × 4 widths) confirmed every acceptance criterion and found D1 (high: a no-op archive update reset the parent row's `xmin`, so snapshots, and in M5 recipe lines, could be added later), D2 (medium: a long cookie type name overflowed the calculator at 360/768 px), D3 (low: the saved view could be a cent off the preview, from rounding the 4 dp totals again) and D4 (low: valid extreme inputs crashed the save, silently in the UI). All fixed (migration `insert_transaction_guards` with `inserted_xact`, D-42; wrapping heading; saved money from the exact snapshot; `TOO_LARGE` + an alert on any failed save), plus the archived-type recalculate note. Verified after the fixes: `pnpm verify` (832 unit, 410 integration, build) and checkpoint C1, the full e2e suite (333 passed, 120 viewport skips). Not committed yet.
>
> Task slices (each verified with targeted tests; `pnpm verify` + QA at the end of M6, then checkpoint C1):
> T6.1 ✅ temporary calculator (page, live results, stock warnings; reads only) · T6.2 ✅ schema: `recipe_calculations` + `cost_snapshots` (ESTIMATED, INGREDIENT) with CHECKs and an immutable snapshot · T6.3 ✅ save: inputs only, server recomputes and snapshots, idempotency key, tampered totals ignored, no movements · T6.4 ✅ saved list + view + "recalculate with current prices" (opens the calculator) + archive · T6.5 ✅ print/share sheet (saved and temporary) · T6.6 ✅ optional expected oven time (last, so it can move to the backlog if the owner decides so).

**Goal:** scale one cookie type to any count and size. Temporary or saved. Never touches stock.

Tasks
- Calculator page: choose cookie type (+ version, default current), cookies planned, raw weight per cookie, optional expected oven time. Results: total dough, factor, ingredient table (display qty, plus "costed as N" for pieces), total ingredient cost, cost per cookie, cost sources, stock warnings ("short by X").
- Live preview client-side with the shared calc. "Save calculation" posts the inputs only, and the server recomputes and stores the snapshot (`recipe_calculations` + `ESTIMATED` cost snapshots).
- Saved calculations list (name, type, date, cookies × weight, cost/cookie) with view, recalculate with current prices, archive.
- Printable/shareable sheet (ARCH §7.6) with the logo. Cost section optional.

Acceptance criteria
- G-01/G-02/G-03 reproduced in the UI (840 g, factor 1.4, 1.4 eggs costed as 2).
- The number of stock movements is unchanged after any calculator use (asserted in tests).
- A saved calculation keeps its numbers after ingredient prices change. Recalculate shows the new numbers without overwriting the saved one.
- Server ignores any client-sent totals.
- The print page fits A4 and is readable on a 360 px phone.

Required tests
- Integration: save recomputes on the server (tampered totals ignored). Snapshot is immutable. No movements created.
- E2E: temporary calc → save → reopen → print view. Calculator at 4 widths with overflow + axe.

---

## M7: Baking sessions (drafts)

> **Done 2026-10-19.** T7.1 done 2026-10-18: migrations `baking_sessions` (models `BakingSession`, `BakingSessionItem`, `BakingConsumption`, enum `BakingStatus`; `cost_snapshots` gets the session and item parents, its one-parent CHECK widened and per-parent uniques; CHECKs on inputs, costs and each status's fields; triggers: sessions never deleted, start as drafts, moves only DRAFT → CONFIRMED/CANCELLED and CONFIRMED → REVERSED, non-drafts frozen except reversal fields and a one-time correction link; items change only in a draft; a draft's ESTIMATED snapshots are replaced on save, ACTUAL ones and consumption need a confirmed session, D-44) and `baking_session_transitions` (fix: a draft could jump to REVERSED, found by the new tests). Tests: `tests/integration/baking/schema.test.ts` (35); full integration suite passed (445). T7.2 done 2026-10-18: `baking/schemas.ts` (`createDraftSchema`, `updateDraftSchema`, `cancelDraftSchema`: oven hours + minutes ≤ 24 h, waste ≤ produced, one item per version, at most 20 items), `baking/service.ts` (`createDraft` at today's oven rate with form-key replay and `FORM_REUSED`, `updateDraft` and `cancelDraft` claimed by a conditional update on `status = DRAFT` and `lock_version` → `STALE` / `NOT_DRAFT` / `NOT_FOUND`; ESTIMATED INGREDIENT and OVEN snapshots per item and per session, oven split with `allocateOven`; archived versions refused for new items but kept in an existing draft; `TOO_LARGE`; D-45), `baking/actions.ts` (`createBakingDraft`, `updateBakingDraft`, `cancelBakingDraft`, added to the authz table). Tests: `baking/schemas.test.ts` (25 unit), `tests/integration/baking/drafts.test.ts` (15: G-07/G-08/G-09/G-11 snapshots, 0 minutes and incomplete prices, replay and parallel double submit, archived/unknown versions, replace on update, rate snapshot kept after a rate change, stale edit changes nothing, archived type kept, cancel once and read-only, stale cancel, tampered totals ignored, server validation, no session, no movements). Checked: lint, typecheck, unit (858), integration (469), build. T7.3 done 2026-10-18: `/baking` replaces the placeholder (newest baking day first: date and status badge, cookie types with versions, cookies, oven time, cost per cookie marked as an estimate, incomplete-price marker; filters for status and an inclusive day range in the URL, invalid values fall back to all), `/baking/[id]` (read-only: status, who recorded/cancelled it, oven time, rate snapshot, temperature, preheating, cookies produced and saleable, dough, estimated ingredient/oven/total cost, per cookie and per saleable cookie; per item the same with its oven share; notes; "Cancel draft" with an inline confirmation and focus kept); `baking/queries.ts` (`listSessions`, `getSession`, from the ESTIMATED snapshots, unrounded strings), `sessionFiltersSchema`, `/baking/[id]` in `route-ids`; `qa2-shell` now uses the `/reports` placeholder. Tests: `tests/integration/baking/queries.test.ts` (5: G-07 view and totals, G-11 per cookie and per saleable, all wasted → no per-saleable cost, cancelled by, list order and contents, status and day-range filters), `schemas.list.test.ts` (2), `route-ids.test.ts` (+6), e2e `tests/e2e/baking.spec.ts` (list, filters, view figures, cancel with focus, 404; 4 widths, axe + overflow). Checked: lint, typecheck, unit (867), integration (474), e2e `baking`, `qa2-shell`, `pages` (4 widths). T7.4 done 2026-10-18: `/baking/new` ("New session" on the list) and `/baking/[id]/edit` ("Edit draft" on a draft's view; other statuses redirect to the view) with `SessionEditor`: baking date (today by default), oven hours + minutes, the session's oven rate read-only (today's setting for a new draft, the snapshot when editing), items (one "cookie type and version" picker, current marked, archived only where the draft already has them; choosing one fills the recipe's standard weight and yield; cookies produced, wasted), optional temperature, preheating and notes; error summary, form key, lock version. `SessionPreview` shows the live estimate per item (dough, ingredients, oven share, total, per cookie, per saleable) and for the session, a missing-price warning and "short by" warnings for every ingredient across items (never blocking). New pure `estimateSession` in `session.calc.ts`, now also used by `baking/service` so the saved estimate equals the preview; `getSessionEditorData` (versions with today's estimate costs, stock, rate). Tests: golden `estimateSession` (G-07/G-08/G-09/G-11, incomplete, all wasted), `SessionPreview.test.tsx` (4: G-07 figures, shortages across items, G-09 + missing prices, waits for valid inputs), `getSessionEditorData` integration (3), e2e two-type draft through the UI (G-07 split shown, stock warning, waste > produced refused with the summary, save, edit to one type with 45 min → G-09, no movements; 4 widths, axe + overflow). Checked: lint, typecheck, unit (878, coverage thresholds met), integration (477), e2e `baking` (4 widths). T7.5 done 2026-10-18: "Start a baking session" on a saved calculation (hidden when its cookie type is archived) opens `/baking/new?calculation=<id>`, and `/baking/new` links to the saved calculations; the editor starts with one item at the calculation's version, cookies and weight, and its expected oven time as hours + minutes; an archived version falls back to its type's current version (as Recalculate), an archived type leaves the item empty, with a note saying which; costs are today's (`prefillFromCalculation`, the page composes calculator and baking). Tests: `prefill.test.ts` (4), e2e saved calculation → prefilled draft → saved (4 widths, axe + overflow); calculator e2e specs re-run (45 passed). M7 milestone checks: `pnpm verify` passed (882 unit, 477 integration, build). Independent M7 QA (`schemas.qa7.test.ts`: 70 unit, `session.calc.qa7.test.ts`: 15 unit, `baking.qa7.test.ts`: 28 integration, `qa7-baking.spec.ts`: 9 e2e × 4 widths) confirmed every acceptance criterion (goldens in calc, snapshots, view and UI; no movements; rate snapshot; waste and duplicate refused server-side; parallel stale saves/cancels; idempotent parallel create; D-36 form key; DB guards; authorization) and found QA7-4 (medium: long unbroken notes widened the editor at 360 px), QA7-1 (low: a replayed form key with different notes/temperature/preheat returned the old draft instead of `FORM_REUSED`), QA7-2 (low: a NUL character in notes crashed the save) and QA7-3 (low: a factor rounding to 0 at 10 dp crashed the save). All fixed (single shrinkable grid column below `sm`; the replay compares every field; notes refuse NUL; `TOO_SMALL`), plus `NOT_DRAFT` before any version check on a non-draft (QA observation; new test). Verified after the fixes: lint, typecheck, baking unit (140) and integration (86 + the new test), e2e `qa7-baking` + `baking` (48 of 49; the one failure, a 5 s URL wait in a QA overflow test at 1920 under the 4-width load, passed 3 of 3 when repeated alone). Full e2e is next at checkpoint C2 (after M8).
>
> Task slices (each verified with targeted tests; `pnpm verify` + QA at the end of M7):
> T7.1 ✅ schema: sessions, items, consumption, session/item cost snapshots, CHECKs and draft-only triggers · T7.2 ✅ draft service + actions: create (form key, oven rate snapshot), update (lock_version, STALE), cancel; ESTIMATED snapshots per item and session; waste ≤ produced, one item per version; no movements · T7.3 ✅ session list (status, date range) + read-only session view · T7.4 ✅ draft editor with live preview (per item and session; G-07/G-08/G-09/G-11) and stock warnings · T7.5 ✅ "Start from saved calculation" prefills one item · e2e: two-type draft at 360 and 1280.

**Goal:** record multi-type baking sessions as drafts with estimated costs.

Tasks
- Migration `baking_sessions` (sessions, items, consumption, cost_snapshots + CHECKs).
- Session list (filters: status, date range) and a draft editor: baking date, oven time (h + min), optional temperature/preheat/notes. Items: cookie type + version (default current), raw weight per cookie, cookies produced, waste. Oven rate snapshot shown read-only.
- Live preview: per-item dough, ingredient cost, oven share, total, cost per cookie, cost per saleable cookie, plus session totals and stock warnings.
- Save draft (lock_version, idempotency key on create). Writes `ESTIMATED` snapshots. Cancel draft.
- "Start from saved calculation" prefills one item.

Acceptance criteria
- G-07/G-08/G-09/G-11 reproduced in the UI.
- One cookie type takes 100 % of the oven cost.
- Draft and cancelled sessions create **zero** stock movements.
- An oven rate change after the draft was created doesn't change that draft's rate.
- Waste > produced is rejected. The same recipe version can't be added twice.
- A stale edit (lock_version mismatch) is rejected with a "reload" message.

Required tests
- Integration: draft CRUD, cancel, no movements, rate snapshot, lock_version conflict.
- E2E: two-type session draft at 360 and 1280 with correct allocation shown.

---

## M8: Confirm and reverse baking sessions

> **Done 2026-10-19 (QA'd, verified; checkpoint C2 passed; uncommitted).** Migration `baking_confirmation` (`confirmed_xact`, guards narrowed to the confirming transaction, D-46); `confirmSession`, `reverseSession`, `duplicateSession` + actions; confirm panel (deductions, today's WAC, shortages), confirmed view (actual vs estimated per item, stock used with ledger links), reverse with a required reason, duplicate. Tests: `confirm.test.ts` (13), schema guards updated, e2e journey at 360 and 1280. `pnpm verify` passed (967 unit, 528 integration, build). QA (`baking.qa8.test.ts` 10, `schemas.qa8.test.ts`, `qa8-baking.spec.ts`) confirmed every criterion; QA8-1 (ingredient cost = ledger values, owner decision) and QA8-2 (flaky global movement count in e2e) resolved. C2: full e2e 382 passed, 5 failed: a global movement count in `calculator.spec.ts` (same flake, scoped) and 3 late page waits at 1920 that passed when re-run (also the whole 1920 project: 87 passed). Security review: no critical/high/medium; fixed NUL refused in every free-text field (`hasNoNul`, `lib/names.ts`), `lockVersion` ≤ 2³¹−1, and `TOO_LARGE` at confirm (`input-hardening.security.test.ts`, 24). After fixes: unit 970, integration 562, lint, typecheck, build.

**Goal:** transactional, exactly-once stock deduction and auditable correction.

Tasks
- `baking/service.confirmSession` (ARCH §6.2) using `inventory.consumeStock`. Persist consumption, costs and `ACTUAL` snapshots.
- Confirm dialog: summary of deductions per ingredient (pieces whole), total cost and cost per cookie. Shortages listed all at once if confirmation fails.
- Confirmed session view (read-only): estimated vs actual per item, consumption table, ledger links.
- `reverseSession` with a required reason (destructive styling, text + icon). "Duplicate as new draft" for corrections.

Acceptance criteria
- Confirmation deducts exactly the computed quantities (eggs whole, D-01) in one transaction, and persists costs matching the M2 calc, with ingredient costs taken from the ledger values of the deductions (D-46).
- Two parallel confirmations → one success, one `ALREADY_CONFIRMED`, one set of movements.
- Insufficient stock → no writes, session remains a draft, all shortages reported.
- Reversal restores stock via linked REVERSAL movements. A second reversal is rejected. A confirmed session can't be edited or deleted by any action.
- Confirmed costs don't change when prices change later.

Required tests
- Integration: all baking items in ARCH §8.3, plus cost persistence equal to the calc output, plus ledger replay invariant after confirm and reversal.
- E2E: draft → confirm → ingredient stock decreased → reverse → stock restored → duplicate as draft. At 360 and 1280.

---

## M9: Dashboard

> **Done 2026-10-19 (with M10, one round; QA'd, verified; uncommitted).** Dashboard: quick actions, summary figures (ingredients, low stock, stock value, sessions and cookies this month and all time, confirmed only), low-stock list, estimated cost per cookie by type, 5 recent sessions, logo welcome state; phone "Record bake" opens `/baking/new`. Reads in `reports/queries.ts` (D-47). Tests: `tests/integration/reports/reports.test.ts` (dashboard vs direct queries), e2e `reports.spec.ts` (4 widths, quick actions, 44 px targets).

**Goal:** the at-a-glance home screen from plan §3.

Tasks
- Cards: ingredient count + low-stock alerts (list with links), current stock value (Σ stock × WAC), sessions and cookies produced (this month / all time, excluding reversed), recent sessions, estimated cost per cookie by type (current version, standard weight), quick actions (Add stock, Calculate recipe, Record baking session).
- Responsive grid: 1 column → 2 → 3/4 columns. Logo empty state for a brand-new install.

Acceptance criteria
- Every number matches a direct query (integration test). Reversed/cancelled sessions are excluded.
- Quick actions reachable within one tap on mobile (bottom bar) and on the dashboard.
- No overflow or axe violations at 4 widths.

Required tests
- Integration: dashboard query results against seeded fixtures.
- E2E: dashboard at 4 widths. Quick actions navigate correctly.

---

## M10: Reports

> **Done 2026-10-19 (with M9).** `/reports` and the 8 report pages, each with a date range (URL, bad values = all time, backwards swapped), `ResponsiveTable`, reversed sessions badged and out of totals (D-47). Tests: one hand-worked fixture reconciled with the ledger and session records (`reports.test.ts`, 18), `schemas.test.ts` (5), e2e every report at 360 and 1920 (overflow + axe). `pnpm verify` passed (983 unit, 580 integration, build). Combined QA (`reports.qa9.test.ts`, `qa9-reports.spec.ts` incl. hostile URL params) found D1 (medium: price changes compared across pack sizes, not per option), D2 (medium: dashboard stock value left out archived ingredients still holding stock) and D3 (low: cost-per-cookie report didn't list reversed sessions); all fixed, plus "this month" now the whole calendar month. After fixes: reports integration 20, e2e `reports` + `qa9-reports` at 4 widths (13 passed), lint, typecheck, build.

**Goal:** the reports listed in plan §8. Read-only.

Tasks (each with a date-range filter and responsive table/cards; CSV export and charts are in the backlog, owner decision 2026-10-18, D-43)
1. Ingredient cost per recipe (per version).
2. Cost per cookie by type and raw weight (from confirmed items).
3. Total cost per baking session (ingredients / oven / total / per cookie).
4. Oven cost per session and per cookie.
5. Ingredient consumption and remaining stock.
6. Production quantities and waste (produced, saleable, waste %, vs expected yield).
7. Historical costs and price changes (purchase prices per option over time, WAC history from the ledger).
8. Estimated vs actual production cost (per item and per type, with variance amount and %).

Acceptance criteria
- Report totals reconcile with the ledger and session records (integration tests with fixtures).
- Reversed sessions are excluded from totals but listed with a badge.
- Wide tables scroll inside their own container with a visible affordance. The page itself has no overflow.

Required tests
- Integration: each report query against a fixed fixture with hand-computed expected values.
- E2E: open each report at 360 and 1920. Overflow + axe.

---

## M11: Hardening and release readiness (pre-hosting)

**Goal:** close the remaining plan §11 items, short of deployment.

> **Done 2026-10-19 (QA'd, verified; checkpoint C3 passed).** Static CSP + COOP (D-48, supersedes D-29; `security-headers.spec.ts`); `pnpm audit --prod` clean, `braces` dev-only with no patch (ARCH §11.7); NUL refused in the admin name. `pnpm backup`/`pnpm restore` (`scripts/*.sh`, OPERATIONS.md; round trip with ledger replay, `backup-restore.test.ts`). Cookie type images (D-43: byte-sniffed, ≤ 2 MB, ≤ 40 MP, re-encoded WebP, private folder, admin-only route; `images.test.ts`, `cookie-images.spec.ts`). Accessibility: 320 px reflow, 200 % zoom, keyboard journey (`accessibility.spec.ts`); VoiceOver is manual (OPERATIONS §6). `pnpm verify` passed (990 unit, 608 integration, build). C3 full e2e: run 1 found two report pages overflowing at 360/640 with long names (fixed: wrapping name cells) and a slow baking editor from per-version queries (fixed: `listPickableVersions`, 2 queries); run 2: 414 passed, 2 draft-save timeouts at 360 that passed 3/3 alone (wait raised to 15 s like other saves). QA (`qa10-images.test.ts` 24, `qa10-backup-hostile.test.ts` 14, `qa10-release.spec.ts`: plan §12 journey through the UI at 360 and 1920) confirmed every criterion; QA10-D1 (failed image unpack left a half restore) and QA10-D2 (symlinks kept on restore and followed when served) fixed: images unpacked and vetted before the database restore, `readImage` refuses non-regular files. After fixes: operations + image integration (58), lint, typecheck, build.

Tasks
- Security pass: run `/security-review`, check headers/CSP, rate limit, logs for secrets, dependency audit (`pnpm audit`).
- Accessibility pass: keyboard walkthrough of all journeys, screen reader smoke test (VoiceOver), 200 % zoom and 320 px reflow check.
- Backup and restore: `scripts/backup.sh` / `restore.sh` (`pg_dump -Fc`), a restore test into a scratch DB, `docs/OPERATIONS.md` with the procedure and the requirement to schedule backups once hosting is chosen.
- Cookie type images (business plan §5, owner decision 2026-10-18, D-43): simple optional upload (JPG/PNG/WebP, ≤ 2 MB, type checked from the file content), stored on local disk in a private folder outside `public/`, served only to signed-in admins, shown on the cookie type list and page; the backup procedure covers the folder. Revisit storage when hosting is chosen.

Acceptance criteria
- No high/critical issues from the security review or `pnpm audit` left unresolved without a recorded reason.
- Backup → restore round-trip verified, with the ledger replay invariant holding on the restored DB.
- All e2e journeys pass at 4 widths. Zero serious/critical axe violations.
- Plan §12 first-release success criteria demonstrated end-to-end on a phone-sized viewport and a desktop.

Required tests
- Integration: restore round-trip script test (can be marked slow).
- Full `pnpm verify` + `pnpm test:e2e`.

---

## M12: Deployment to the OVH VPS (done 2026-10-19)

> **Repo side done 2026-10-19.** `Dockerfile`, `.dockerignore`, `docker-compose.prod.yml`, `deploy/haru.caddy`, `scripts/{deploy,init-server-env,offsite-backup,smoke}.sh`, Compose mode in `scripts/pg-common.sh`, `docs/DEPLOYMENT.md` (D-49). Checked on the Mac against a real production stack (separate project and volume): build, migrations, health (production), admin creation, HTTP sign-in and dashboard, CSP, data and images surviving `down`/`up`, backup and restore drill in Compose mode, off-site copy with `rclone check` (local target), `smoke.sh`. Tests: `server-scripts.test.ts` (5) + operations suite (24). **Server done 2026-10-19:** lecture app and Caddy backed up off the server; 2 GB swap; Docker 29.9 / Compose 5.6; deploy key (read-only) and clone; `.env` generated; image built (4 min) and started; admin created; health ✔ (production, 13 migrations); Caddy site imported, validated and reloaded (lecture site unchanged, 200); nightly off-site backup to R2 (rclone 1.75; Ubuntu's 1.60 got 501 on first tries) scheduled 02:00 Colombo; restore drill into a scratch database ✔; `smoke.sh` from outside 10/10 (HTTPS, headers, HSTS, ports 3000/5432 closed); reboot: both sites back on their own, smoke 10/10 again; owner signed in on phone and computer. Follow-up for the owner: add `import /etc/caddy/haru.caddy` to the lecture repo's `deploy/Caddyfile`.

**Goal:** run v1 at `https://haru.lecturenoteai.space` on the owner's existing OVH VPS (Ubuntu 24.04, 2 vCPU, 3.7 GB RAM, Singapore/Asia), next to the existing `lecturenoteai.space` app, without changing that app. Owner decisions 2026-10-19: OVH VPS, shared with the existing app, subdomain for now (own domain later).

Server facts (read-only checks, 2026-10-19): Caddy (systemd) owns 80/443 and proxies `lecturenoteai.space` to uvicorn on `127.0.0.1:8000`; ufw allows only 22/80/443; no Docker, no PostgreSQL, no swap; 33 GB disk free. The lecture app's deploy script doesn't rewrite `/etc/caddy/Caddyfile` (it is installed by hand from that repo's `deploy/Caddyfile`). DNS is on Cloudflare.

Tasks
- Repo: `Dockerfile` (multi-stage, Node 22, Next `output: "standalone"`, non-root user), `docker-compose.prod.yml` (app on `127.0.0.1:3000` only; `postgres:16-alpine` with no published port; named volumes for the database and `IMAGE_STORAGE_DIR`; restart policies; health checks), a migrate step (`prisma migrate deploy`) before the app starts, `scripts/pg-common.sh` able to use the production compose file, `deploy/haru.caddy` (site block: `reverse_proxy 127.0.0.1:3000`, 3 MB request body cap, HSTS), `scripts/deploy.sh` (pull, build, migrate, restart, health check) and `docs/DEPLOYMENT.md` with copy-paste steps for a non-expert owner.
- Server (owner runs the commands, pastes output): back up the lecture app and Caddyfile first; 2 GB swap; Docker Engine from Docker's repository; clone the repo; `.env` with a new secret (never echoed); first start; `pnpm admin:create` in the container.
- Caddy: HARU in its own file `/etc/caddy/haru.caddy`, plus one `import /etc/caddy/haru.caddy` line in the Caddyfile (and the same line in the lecture repo's `deploy/Caddyfile`, so a later reinstall keeps HARU). `caddy validate` before a graceful `systemctl reload caddy`; the lecture site keeps running.
- DNS: Cloudflare A record `haru` → the VPS IPv4, "DNS only" (as the existing site), before Caddy requests the certificate.
- Backups: daily cron running `pnpm backup` against the container database, copied off-site to a private Cloudflare R2 bucket via `rclone` (7 days on the server, 35 days off-site); one restore drill into a scratch database.

Acceptance criteria
- `https://haru.lecturenoteai.space` serves HARU with a valid certificate, the security headers and HSTS; `pnpm health https://haru.lecturenoteai.space` passes.
- `https://lecturenoteai.space` still works and its maintenance flow is unchanged.
- PostgreSQL and port 3000 aren't reachable from the internet (checked from outside).
- An app restart and a server reboot bring HARU back on its own; images and data survive a redeploy.
- A backup lands off-site and a restore drill on the server passes the ledger replay check.
- The owner signs in on a phone and a computer and records a purchase.

Required tests
- Integration: the server scripts' guards (`server-scripts.test.ts`); the Compose mode of backup/restore exercised against a real `docker-compose.prod.yml` stack before the first deploy, then by the restore drill on the server.
- Smoke check against the live URL from outside (`scripts/smoke.sh`: HTTPS and redirect, headers, sign-in redirect, sign-up closed, images need a session, ports 3000/5432 closed), run once after deploy; the owner signs in on a phone and a computer.

---

## M13: Production hardening (proposed 2026-10-19, needs owner approval)

**Goal:** close the open production gaps found after go-live (`docs/OPERATIONS.md` §8). About an hour; the owner runs the server commands, as in M12.

Tasks
- Alerts: a free uptime monitor on `/login` emailing the owner; a check-in ping at the end of `scripts/offsite-backup.sh` (URL from `.env`, optional), alerting when a nightly backup doesn't report.
- SSH: confirm key login, then `PasswordAuthentication no` and `fail2ban`, with a second session open throughout.
- Log rotation for the Compose services (`max-size`, `max-file`).
- Update routine: a monthly `docker compose pull` + `scripts/deploy.sh`, and a reboot when `/var/run/reboot-required` exists; documented in `docs/DEPLOYMENT.md`.

Acceptance criteria
- Stopping the app container triggers an alert email; a missed backup check-in triggers one.
- A password SSH login is refused; key login still works.
- `docker inspect` shows log limits on every HARU container.
- `docs/OPERATIONS.md` §8 updated: gaps 1–4 closed.

---

## Backlog (not scheduled, needs owner approval)

Separate oven runs per session · dark theme · CSV export of reports · report charts · demo seed data (sample ingredients, recipes and stock; when built, `prisma/seed.ts` must refuse a non-local database host) · hosting/deployment · products, packaging, orders, payments, expenses, monthly finance (plan §1: future).

---

## Progress log

### 2026-10-18: Foundation (M0 + the M1 shell)

The owner asked for "Milestone 1: project foundation". In this plan that work is **M0**, plus the responsive shell from M1. Authentication was left in M1 so it can be built and reviewed as one security-sensitive milestone. Decisions D-15 to D-21 are in ARCH §10, and pinned versions are in ARCH §11.

**Completed**
- Next.js 16.4 App Router, TypeScript 6 strict (`noUncheckedIndexedAccess`, `noImplicitOverride`), pnpm 11, Node 22 (`.nvmrc`, `engines`), exact version pins.
- Tailwind v4 with the ARCH §7.2 tokens in `globals.css`, Fredoka + Nunito. The shadcn/ui radix-nova components are adapted for 44 px targets, token-only colours and visible focus.
- Logo moved to `public/brand/logo.png`. `pnpm icons` generates favicon.ico (16/32/48), icon.png, apple-icon.png, logo-192/512.png and logo-256.webp (square, contained, never cropped). `<BrandLogo>`, web manifest.
- Docker Compose Postgres 16 (`haru` + `haru_test`). Prisma 7 (`prisma.config.ts`, driver adapter, generated client on `postinstall`). Baseline migration `20261018010838_init`. `lib/db.ts`, and `lib/env.ts` (Zod: Postgres URL with host and database name; errors name keys, never values) validated at startup in `src/instrumentation.ts`.
- ESLint (Next + typescript-eslint strict) with project rules that ban: literal colours in `src/**` (hex, arbitrary values, CSS colour functions, Tailwind palette classes), `$queryRawUnsafe`/`$executeRawUnsafe`, Prisma imports outside the allowed files (alias, relative and dynamic `import()`), and `parseFloat`/`parseInt`/`Number` in `*.calc.ts`. Prettier + the Tailwind plugin (`format:check` is part of `verify`).
- Vitest `unit` (node + jsdom component tests) and `integration` projects. Integration runs `migrate deploy` once, truncates tables before every file, and refuses any database not named `*_test`. Playwright runs 4 viewport projects against a production build, with the `expectNoHorizontalOverflow` and `expectNoAxeViolations` helpers.
- The app shell and reusable patterns: `AppShell`, `NavList`, `NavDrawer`, `PageHeader`, `ResponsiveTable` (table ≥ 768 px, cards below; focusable, labelled scroll region with a shadow affordance), `EmptyState`, `FormField` (label/hint/error wired with `aria-describedby` + `aria-invalid`), `FormErrorSummary` (takes focus on a failed submit only), `SubmitButton` (pending state). Section placeholder pages, 404, loading splash, error boundary.
- Health check: `pnpm health [url]` checks the env, DB connection (5 s timeout) and pending migrations, and optionally a running app (D-16).
- Baseline security headers (nosniff, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, referrer and permissions policies, no `X-Powered-By`) and `noindex` on every page.

**Verification (final run after the last code change)**
- `pnpm verify` passed: format, lint, typecheck, 84 unit tests, 10 integration tests, build.
- `pnpm test:e2e`: 103 passed, 53 skipped (viewport-specific checks run only at the widths they apply to), 0 failed.
- axe: 0 violations at any impact level.
- `pnpm health`: passed. The hand check that a hex colour in a `.tsx` file fails `pnpm lint` passed.

**Independent QA** (qa-engineer) found no critical or high defects. It reported, and these are now fixed with tests:
- long unbroken text overflowing in `PageHeader`/`EmptyState`
- an unlabelled, unfocusable table scroll region
- `FormErrorSummary` stealing focus on every re-render, plus duplicate IDs
- the Prisma lint rule missing relative and dynamic imports
- env accepting URLs with no host or database
- the phone top-bar logo wrongly marked decorative
- gaps in the colour lint rule, and the `href="#…"` false positive
- the health check hanging on an unreachable host
- `tests/unit` not being collected
- per-file truncation not wired up

**Remaining issues / notes for M1+**
1. `braces@3.0.3` advisory (high, dev-only, through eslint-config-next and shadcn). No patched release exists yet. Re-check with `pnpm audit` (ARCH §11.7).
2. M1 must add `src/lib/auth/**` to the Prisma-import lint allow-list and to the allowed places in CLAUDE.md (Better Auth needs the Prisma client). With `cacheComponents` on, session reads go behind `<Suspense>` (D-15).
3. A full nonce-based CSP needs `proxy.ts` (M1) and is reviewed in M11. Only `frame-ancestors` is set today.
4. The loading splash and the error boundary can't be triggered while every page is static, so they are code-reviewed only. They will get e2e coverage once pages load data (M1+).
5. ~~No commits yet; clean clone simulated.~~ Resolved: real `git clone` of `9178a59` verified (see the re-verification below).
6. The focus ring on shadcn controls is a 3 px full-opacity `ring` with no offset, not the 2 px + 2 px offset outline from §7.2. It is still clearly visible (3.61:1) and recorded as D-19. Other elements use the 2 px + 2 px outline. Since the re-verification, invalid inputs and destructive buttons use the same full-opacity ring.

### 2026-10-18: Independent re-verification of M0 + the M1 shell

The owner asked for independent verification before M1. Every result below comes from commands run in this pass. The final runs were after the last code change.

**Requirements check:** compared commit `9178a59` with the M0 tasks, acceptance criteria and required tests, and with the M1 shell criteria. Every item has a passing test. Nothing contradicts `HARU_Admin_System_Plan.md`. No fake business data or business logic exists in production paths: the section pages say "Not built yet … arrives in Mx", and `prisma/seed.ts` is an empty no-op. No TODO/FIXME, `@ts-ignore`, `eslint-disable` or `any` exists in `src`, `scripts`, `prisma` or `tests`. Every `test.skip` is conditional on viewport width, and QA replaced the one that could skip silently (below).

**Clean clone (real):** `git clone` of `9178a59` → `cp .env.example .env` → `pnpm install --frozen-lockfile` → `pnpm db:up` → `pnpm verify` exited 0. Both I and QA ran it independently. One caveat: `pnpm db:up` from a clone in a folder with another name fails while the main checkout's Postgres holds port 5432, because Compose names the project after the folder. A fresh machine isn't affected. When both checkouts exist, use `COMPOSE_PROJECT_NAME=haru`.

**Independent QA** (qa-engineer) found no critical or high defects. It added tests for:
- icons derived from the logo (pixel comparison)
- the §7.2 token values and WCAG contrast
- the error boundary and the loading splash
- nav hrefs
- one main landmark and one h1 per page
- WCAG text spacing
- nested 404s
- the drawer at 320 px, and its `aria-current` and hidden background

Defects it found, now fixed with tests:
- **Medium:**
  - A focused invalid input or textarea looked the same as an unfocused one (2.4.7), and its ring was 1.39:1. The `ring` colour now wins on focus.
  - The destructive button's focus ring was 30 % opacity (1.67:1). The badge had the same pattern. Both now use the full `ring`.
  - The skip link was 24 px tall when shown, because `focus:not-sr-only` reset its padding. It is now 44 px.
- **Low:**
  - Named CSS colours got past the colour lint rule (D-23).
  - `eslint-rules.test.ts` could time out on a cold ESLint start. It now warms up in `beforeAll`.
  - The long-text check in `qa-shell.spec.ts` skips when its element is missing, and its focus check counted transparent shadows as visible. Stricter replacements are in `qa2-shell.spec.ts` and `qa2-focus-states.spec.ts`.

**Independent security review** (security-reviewer) found no critical or high issues. Fixed with tests:
- **Medium:**
  - Integration test workers had `DATABASE_URL` set to the dev database, so service tests from M2 on would have written to `haru` while truncating `haru_test`. `tests/integration/setup-file.ts` now points `DATABASE_URL` at the guarded test database. Pinned by `test-db-target.security.test.ts` and by `database.test.ts`. That test's dev-DB example now builds the dev URL explicitly, because `process.env.DATABASE_URL` is now the test DB.
  - `Prisma.raw()` and calling `$queryRaw` as a function got past the raw-SQL ban (D-23).
- **Low:**
  - `./db`, `../db` and template-literal `import()` got past the Prisma import ban (D-23).
  - `pnpm dev`/`start` listened on `0.0.0.0`. They now bind to `127.0.0.1` (D-22), and Playwright uses `127.0.0.1:3100`.
  - `pnpm health <url>` had no timeout on the app request and echoed the URL, credentials included. It now times out after 5 s, rejects non-http(s) URLs and URLs with credentials, and prints only the origin. Two new integration tests cover this.

**Verification (final run, after the last change)**
- `pnpm verify` exit 0: format, lint, typecheck, **208 unit**, **14 integration**, build.
- `pnpm test:e2e` exit 0: **134 passed, 82 skipped** (viewport-specific), **0 failed**. This includes the 7 new QA tests that failed before the fixes.
- `pnpm health` passed.
- `pnpm dev` listens on `127.0.0.1:3000` only. `/` and `/inventory` return 200 and `/nope` returns 404. `pnpm health http://localhost:3000` passed.
- `pnpm audit --prod`: no known vulnerabilities.
- `pnpm audit`: 1 high, the dev-only `braces` advisory (still open, item 1 above).
- Secrets scan: only `.env.example` is tracked and `.env` is ignored. The only connection strings in tracked files are fake test fixtures. No `NEXT_PUBLIC_*` secrets. No `*Unsafe` raw SQL outside the lint tests.

**Remaining issues added by this pass**
7. `prisma/seed.ts` guards only on `NODE_ENV`. When M11 adds sample data, it must also refuse a non-local database host, or require an explicit opt-in.
8. ARCH §8.1 says Vitest coverage thresholds are enforced on `lib/**` and `*.calc.ts`, but none are configured yet. Add them in M2, with the first `*.calc.ts`.
9. For M1, the security review notes:
   - `env.ts` must require `BETTER_AUTH_SECRET` (≥ 32 chars) and `BETTER_AUTH_URL`, and reject the dev DB password in production.
   - Allow-list only the specific `src/lib/auth/*` files that need Prisma, not the whole folder.
   - Never call `requireAdmin` inside a `"use cache"` scope.
   - Keep the static CSP limited to `frame-ancestors` once `proxy.ts` adds a nonce CSP.

### 2026-10-18: M1 authentication, authorization and settings

The owner asked for "Milestone 2: admin authentication and authorization". In this plan that is **M1**, which also holds the settings page, so both were built. Decisions D-24 to D-29 are in ARCH §10. Better Auth 1.7.10 is pinned (ARCH §11).

**Completed**
- Better Auth: email/password, sign-up disabled, Prisma adapter, DB-backed sessions (httpOnly, SameSite=Lax, Secure on https, 7 days), no cookie cache. Tables `users`, `auth_sessions`, `auth_accounts`, `auth_verifications`, `auth_rate_limits`, `auth_sign_in_attempts`, `settings` (migration `20261018024236_init_auth_settings`, with CHECKs for lower-case emails, attempt counts and setting keys).
- `src/lib/auth/guard.ts`: `requireAdmin()` / `getAdmin()` (per-request React `cache`, never `"use cache"`), rejecting missing, forged, expired, deleted and disabled sessions. Called by every `(admin)` page, by the layout through the account menu (inside `<Suspense>`), and as the first statement of every Server Action.
- `src/proxy.ts`: signed-out visitors go to `/login?next=…`; `/api/*` gets 401. UX only.
- `/api/auth/[...all]` forwards only `POST /api/auth/sign-in/email` with a JSON body; everything else is 404 (or 415 for non-JSON).
- Sign-in rate limits: 5 per 60 s per IP (Better Auth, DB storage) and 10 per 15 min per account (SHA-256 of the email, atomic upsert, cleared on success, old rows pruned).
- `/login`: logo, RHF + Zod form, one generic error, loading state, focus moved to the error, `method="post"`, safe `next` deep link. Account menu with name, email and "Sign out" in the sidebar and drawer; sign-out ends the session and fully reloads `/login`.
- `pnpm admin:create` (`--reset` resets the password and revokes all sessions): name, email, password with no echo, ≥ 12 characters.
- `lib/action-result.ts`. `env.ts` requires `BETTER_AUTH_SECRET` (≥ 32) and `BETTER_AUTH_URL` (https, or http on localhost); `lib/db.ts` only needs the database keys, so `next build` works without the secret.
- Settings page: oven rate editable (Zod: > 0, ≤ 100,000, ≤ 2 dp, BigInt cents), stored at 4 dp with `updated_by_id`; `pnpm db:seed` creates `oven_rate_lkr_per_hour = 150.0000`.
- E2E runs against `haru_test` with a per-run secret and a signed-in `setup` project (D-26).

**Independent QA** (qa-engineer) added `redirect.qa3.test.ts`, `qa3-auth-settings-edges.test.ts` (44 tests) and `qa3-auth.spec.ts` (12 tests × 4 widths). Defects, all fixed:
- **High:** open redirect: `/login?next=/.//evil.example` normalised to `//evil.example` and was followed after sign-in (and by the signed-in redirect). `safeRedirectPath` now re-checks the normalised path.
- **Medium:** keyboard focus dropped to `<body>` after a failed sign-in (WCAG 2.4.3), because the submit button is disabled while pending. The login error and the settings form's non-field error now take focus.
- **Low:** the sign-in endpoint accepted form-encoded bodies, contradicting ARCH §9; the route now requires JSON (415). After sign-out, the previous page's DOM stayed hidden in the document; sign-out now does a full page load. The "too many attempts" text was duplicated; it lives once in `features/auth/schemas.ts`. The login password max length had a default Zod message.

**Independent security review** (security-reviewer) added `redirect.security.test.ts`, `tests/integration/security/auth-sign-in.security.test.ts` and `tests/unit/server-actions-scope.security.test.ts` (`"use server"` only in `features/*/actions.ts`, no `requireAdmin` under `"use cache"`). Findings:
- **High:** the same open redirect (fixed, above).
- **Medium:** a disabled admin with the right password got `FAILED_TO_CREATE_SESSION` instead of `INVALID_EMAIL_OR_PASSWORD`, confirming the password. The session hook now throws the same error as a wrong password.
- **Low:** `auth_sign_in_attempts` grew without bound (fixed: rows from finished windows are deleted). Nonce CSP not added (deferred to M11, D-29). Lockout of a known admin for 15 min (accepted, D-25). The static authz test could be evaded by `"use server"` elsewhere (closed by the new scope test).
- **Info:** ARCH §9's "JSON only" claim was false (now true, route enforces it). The sign-in JSON includes Better Auth's token, which is useless without the cookie signature; don't add the `bearer` plugin. The dev DB password is not rejected in production (D-27).

Two reviewer expectations were changed because of deliberate fixes, without weakening what they protect: the cross-site form-post tests accept 403 **or 415** (still no cookie and no session), and QA's sign-out test no longer expects a server redirect (it still checks that only that session row is deleted and the cookie stops working).

**Requirements and code check:** each M1 task, acceptance criterion and required test maps to code and a passing test (traceability confirmed independently by QA). Nothing contradicts `HARU_Admin_System_Plan.md`: "secure admin login" and "server-side authorization" are covered, and the oven rate default is the plan's Rs. 150/hour. No TODO/FIXME, `@ts-ignore`, `eslint-disable`, `.only` or `it.fails` in `src`, `scripts`, `prisma` or `tests`; every `test.skip` is viewport-conditional or marks a test that writes shared state and runs at one width. No fake data in production paths: the only default is the plan's oven rate (D-28). The section pages are still the "Not built yet … arrives in Mx" placeholders for later milestones.

**Verification (final runs, after the last code change)**
- `pnpm verify` exit 0: format, lint, typecheck, **317 unit** (27 files), **129 integration** (11 files), build. It passes with no auth keys in `.env`, so a clean clone builds.
- `pnpm test:e2e` exit 0: **226 passed, 91 skipped** (viewport-specific or single-viewport), **0 failed**, including the QA tests that failed before the fixes.
- `pnpm audit --prod`: no known vulnerabilities. `pnpm audit`: the dev-only `braces` advisory only (item 1).
- Secrets: only `.env.example` (empty secret) is tracked; `.env` and `tests/e2e/.auth/` are ignored; the test secret is generated at runtime. No `*Unsafe` raw SQL; one tagged `$queryRaw` and one tagged `$executeRaw` (limiter); no logging of request data.
- Not run: `pnpm dev` against the owner's `.env`, which has no `BETTER_AUTH_SECRET`/`BETTER_AUTH_URL` yet and must not be edited by Claude. **Next action (owner):** add both keys to `.env` (`openssl rand -base64 32`), then `pnpm db:seed` and `pnpm admin:create`, then `pnpm health http://localhost:3000`.

**Remaining issues added by this pass**
10. Admins can only be disabled in the database (`users.disabled_at`); a CLI flag or settings UI is not in v1 scope.
11. With a stale or expired cookie, `requireAdmin()` redirects to plain `/login` and the deep link is lost (the proxy only keeps it when there is no cookie).
12. Session cookies can't be refreshed from Server Components, so a session lasts at most 7 days from sign-in (safe; ARCH §9 updated).
13. pnpm auto-installed Better Auth's optional peers (`mysql2`, `pg`, `kysely`), which the app doesn't use. Consider `autoInstallPeers: false` in M11.
14. Nonce-based CSP (D-29) and the per-account lockout trade-off (D-25) are revisited in M11. Item 9's notes are done, except rejecting the dev DB password in production (D-27).


### 2026-10-18: Ingredients and inventory (M2 + M3 + M4)

The owner asked for "Milestone 3: ingredients and inventory". In this plan that is M3 and M4, and M2 (the maths kernel they depend on) came first. Decisions D-30 to D-36 are in ARCH §10. New pinned packages: decimal.js 10.6.0 and fast-check 4.10.2 (ARCH §11).

**Completed**
- M2: `lib/decimal.ts`, `lib/money.ts`, `lib/units.ts`, `lib/dates.ts` (Colombo business days), `lib/domain-error.ts`, and `stock.calc.ts`, `recipe.calc.ts`, `scale.calc.ts`, `session.calc.ts`. Golden examples are in `tests/helpers/golden.ts`, with fast-check properties: WAC between bounds, oven shares sum exactly, factor 1 is the identity, pieces round up by less than 1.
- M3:
  - Migration `ingredients_and_purchase_options`, with CHECKs.
  - Ingredient list with search, category filter, show archived, low-stock badge, and cards below 768 px.
  - Create and edit ingredient: grams per unit by unit; base-unit lock enforced by the service and a DB trigger.
  - Archive and restore.
  - Pack sizes: add, edit, archive, restore, with kg/L input and the latest price.
- M4:
  - Migration `stock_ledger`: purchases and movements, append-only triggers, sign and reason CHECKs, indexes.
  - `inventory/service.ts`: `recordPurchase`, `recordStockChange` (opening, adjust in/out, waste), `reversePurchase`, `consumeStock(tx)` and `reverseMovements(tx)`. Each locks rows in id order and writes the movement and the new stock in one transaction.
  - Purchase form: saved pack size or a new one ("save as pack size" on by default), price pre-filled, inline price-change confirmation, live preview, idempotency key.
  - Ingredient page: stock, WAC, value, pack sizes, purchase history (the price history), and a paginated ledger with type and date filters.
- Migration `ingredient_name_key_and_purchase_label` (QA fixes D5 and D6 below).
- Proxy 404 for malformed ids (D-35). Forms reset with a fresh key when Next shows their page again (D-36). The phone "Add stock" quick action opens the purchase form.

**Verification (after the last code change)**
- `pnpm verify`: exit 0. Format, lint, typecheck; 631 unit tests (coverage thresholds met); 231 integration tests; build.
- E2E:
  - Full suite before the QA fixes: 230 passed, 0 failed, 115 skipped (2 workers).
  - QA's own full run: 235 passed, 2 failed, and both were D4.
  - After the fixes, only `tests/e2e/qa4-inventory.spec.ts` was rerun, at the owner's request not to repeat the full suite: 8 passed, 0 failed. It includes the D4 overflow check at all four widths.
- Required tests now exist and pass for:
  - every ARCH §8.3 purchase and ledger item: rollback after a forced failure, 10 concurrent purchases, triggers blocking UPDATE/DELETE, replay invariant, idempotency keys, reverse rules
  - G-04/G-05 through the UI at 360 and 1280
  - double-clicking "Save purchase"
  - unauthenticated rejection for all 9 new actions

**Independent QA** (qa-engineer, `*qa4*` test files) confirmed every acceptance criterion it could check. The defects it found are fixed, and each has a test:
- **D1 (medium-high):** outgoing quantities with more than 4 dp broke the ledger replay (`qty_delta` and `stock_after` were rounded separately). Quantities are now rounded to 4 dp first. The stock check still uses the unrounded request.
- **D2 (medium):** `consumeStock` accepted fractional pieces. Now refused.
- **D3 (medium-low):** an archived g pack size could be restored and bought after the ingredient switched to pieces. Changing the base unit now deletes the archived pack sizes, which can't be referenced yet. Purchases also refuse a fractional pack of pieces.
- **D4 (medium-low):** `BackLink` overflowed at 360/768 with a long unbroken name. It now wraps.
- **D5 (low):** names such as "ΟΔΟΣ honey" failed the `name_key = lower(name)` CHECK because JavaScript and Postgres lower-case differently. A trigger now sets the key (D-31).
- **D6 (low):** purchase history showed the pack size's current label. Purchases now store `pack_label`.
- Also fixed: an archived pack size could be edited through the action. It now has to be restored first.

**Changes to earlier tests and config (disclosed)**
- `playwright.config.ts`: `workers: 2`, because at 4 one server queued requests for 10 s+ (D-36).
- `auth.spec.ts`: failed sign-in checks use the 15 s wait the file already used for successful sign-ins.
- `navigation.spec.ts`: "Add stock" now expects `/inventory/purchases/new`.
- `qa2-shell.spec.ts`: the long-text check moved to `/recipes` (Inventory is no longer a placeholder).

No assertion was removed or weakened.

**Not done / notes**
1. No security review was run for this work, because the owner asked for QA only. Recommended before release: the new actions, raw SQL locks and triggers.
2. A well-formed but unknown id gives a soft 404 (200 + `noindex`) (D-35).
3. QA observations, not defects:
   - Editing a pack size's latest price needs no confirmation (it is an explicit edit).
   - `consumeStock` callers must keep their idempotency keys distinct from `manual:` and `purchase:` (baking uses `bake:…`).
4. The dashboard low-stock card is M9.
