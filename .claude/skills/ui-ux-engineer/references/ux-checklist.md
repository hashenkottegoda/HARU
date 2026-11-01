# UX checklist

Use this as a scan, not a form to fill in. Only record findings you can point to.

## 1. Task flow and information architecture
- The primary task is reachable in ≤ 2 taps from the nav or the mobile quick-action bar (Add stock · Calculate · Record bake).
- One clear primary action per screen; secondary actions are visually quieter; destructive actions are separated and labelled.
- The page answers "where am I, what can I do, what happened?" (title, `PageHeader`, breadcrumbs/`BackLink`, feedback).
- Steps follow the owner's real order (e.g. weigh → enter → confirm), with no detours to other pages to look things up.
- Navigation labels match the plan's vocabulary (cookie type, recipe version, baking session, purchase option).

## 2. Forms and data entry
- Every input has a visible `<Label>`; placeholder is never the label.
- Units are visible next to quantities (g, ml, piece) and money shows `Rs.`.
- Right keyboard on mobile: `inputMode="decimal"` for quantities/prices, `numeric` for counts; `enterKeyHint`; inputs ≥ 16 px.
- Sensible defaults (today's date, last used purchase option, base unit) and nothing asked that the system already knows.
- Validation: inline on blur or after the first submit, never while typing the first character; messages say what to do ("Enter a quantity above 0"), linked with `aria-describedby` and `aria-invalid`.
- Failed submit: `FormErrorSummary` at the top receives focus and links to each field.
- Submit is disabled and shows progress while pending; double submit is impossible (idempotency key on create).
- Risky changes (price change on a purchase option, confirming a session, reversal) get an explicit confirmation that states the consequence in numbers.
- Long forms are grouped with headings/fieldsets; two columns only from `md` up.

## 3. Feedback and states
- Empty state uses `EmptyState` with the logo (`lg`), a one-line explanation and the next action.
- Loading: skeletons shaped like the content, or the `LoadingSplash` for whole routes; no spinner-only pages for > 300 ms.
- Success: toast or inline confirmation announced via `aria-live="polite"`, and the UI reflects the new state without a manual refresh.
- Errors: plain language, what happened and what to do; server errors never show stack traces or raw codes.
- Shortages and warnings list all problems at once (e.g. every ingredient short for a session), not one per attempt.
- Status uses text + icon + colour, never colour alone (✓ Confirmed, ⚠ Low stock, Estimated vs Actual).

## 4. Data display
- Numbers are `tabular-nums` and right-aligned in tables; money is `Rs. 1,234.50`; fractional piece quantities show the whole-count note.
- `ResponsiveTable` gives cards below `md`; card titles are the most identifying field, with key numbers visible without expanding.
- Wide tables that must stay tabular scroll in their own region with a fade affordance, `tabindex="0"` and `aria-label`.
- Long names wrap (`min-w-0`, `break-words`); nothing is truncated without a way to read the full text.
- Estimated vs actual costs are clearly distinguished (`CostSourceBadge`).

## 5. Responsive layout (360 / 768 / 1280 / 1920)
- No horizontal page overflow at any width (`expectNoHorizontalOverflow`).
- Nothing hidden under the sticky mobile quick-action bar or top bar; safe-area insets respected.
- Touch targets ≥ 44×44 px with ≥ 8 px spacing between adjacent targets.
- Content width is capped on large screens (`max-w-screen-2xl`), with readable line length (~45–80 characters) for prose.
- Side-by-side panels (calculator inputs/results) only at ≥ 1536 or where space allows; results stay visible near inputs on mobile.

## 6. Accessibility (WCAG 2.2 AA)
- Landmarks (`header`, `nav`, `main`), skip link, one `h1`, no skipped heading levels.
- Visible focus ring (`ring` token, 2 px + 2 px offset) on every interactive element; focus not obscured by sticky bars (2.4.11).
- Logical tab order; dialogs trap focus and return it to the trigger; Escape closes.
- Contrast: text ≥ 4.5:1 (≥ 3:1 large), non-text UI ≥ 3:1. Stick to the measured token pairs in ARCH §7.2.
- Icon-only buttons have an accessible name; decorative icons are `aria-hidden`.
- Dragging is never the only way to do something (2.5.7); target size ≥ 24 px minimum, 44 px in this project (2.5.8).
- Redundant entry avoided within a flow (3.3.7); authentication has no cognitive test (3.3.8).
- `prefers-reduced-motion` respected; no content flashes.
- Page `<title>` follows "Page · HARU Admin".
- Axe: zero serious or critical violations (`expectNoAxeViolations`).

## 7. Content and microcopy
- Buttons are verb + object ("Add purchase", "Confirm bake"), never "Submit" or "OK".
- Same word for the same thing everywhere; matches the plan's terms.
- Sentence case; short; British/Sri Lankan English spelling as used in the plan.
- Helper text explains why when a rule may surprise (e.g. "Eggs are costed at whole numbers").
- Destructive confirmations name the item and the consequence ("Reverse session 12? Stock will be returned and costs marked reversed.").

## 8. Brand and visual craft
- Logo via `<BrandLogo>` in every place listed in ARCH §7.1, at the listed size.
- Only colour tokens; `brand`/`cookie` decorative only; pink and destructive never confused.
- Fredoka for headings, Nunito for body; consistent spacing scale and radii; aligned edges.
- Visual hierarchy: one focal point per section; avoid more than three text sizes in a card.
- Images reserve their space (no layout shift); cookie images have meaningful alt text or are decorative.

## 9. Performance (perceived and real)
- First meaningful content and primary action render quickly; slow sections stream behind `Suspense`.
- No layout shift from late-loading images, fonts or banners.
- Inputs respond instantly (INP); live previews don't block typing.
- Client JavaScript limited to interactive leaves.

## 10. Print and share (recipe sheet)
- A4 print layout fits without clipped tables; logo header at `md`; cost section off by default when sharing.
- Share uses the Web Share API, otherwise copies a readable plain-text version.
