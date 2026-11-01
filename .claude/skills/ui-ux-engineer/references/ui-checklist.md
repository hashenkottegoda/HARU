# UI checklist (visual design and craft)

Use this as a scan, not a form to fill in. Only record findings you can point to (a screenshot region, a selector or a line of code). Check at 360 and 1280 at minimum.

## 1. Visual hierarchy
- **Squint test:** with the screenshot blurred, the page title, the focal point (lead number or primary action) and the main content groups are still clear.
- There's one focal point per screen and one per section. The primary action is the only filled `primary` button in its area; the others are `outline`, `secondary` or `ghost`.
- Importance is shown by size, weight, position and contrast, in that order, before colour.
- Lead numbers (cost per cookie, total cost, stock on hand) are larger than their labels; labels are `muted-foreground` and smaller.
- Content reads naturally top-to-bottom on mobile and left-to-right, top-to-bottom on desktop, and the most-used content comes first.
- Nothing competes for attention without a reason: no more than one badge colour per row, no stacked borders, no decoration next to data.

## 2. Layout, grid and spacing
- Everything sits on the 4 px grid and uses the spacing scale. No odd values (`mt-[13px]`) without a reason.
- Proximity: related items are closer together than unrelated ones. A label sits closer to its input than to the previous field.
- Alignment: left edges line up across headings, cards and form fields. Numbers align on the right in tables, and cards in a row share a top edge and height.
- Page gutters and card padding are consistent across pages at each breakpoint.
- Desktop: content is capped (`max-w-screen-2xl`), forms aren't stretched across 1920 px (prefer `max-w-2xl` for single-column forms), and white space is used on purpose.
- Mobile: content is single column with no cramped side-by-side fields; the primary action is reachable by thumb and not hidden under the bottom bar.
- Grids collapse gracefully at 768 (no orphaned single card on a wide row unless intended).
- Nested radii are parallel (inner radius = outer − padding).

## 3. Typography
- Headings use Fredoka (`font-heading`, semibold, `text-balance`); body, labels, inputs and numbers use Nunito.
- One `h1` per page in the page-title size. Section and card titles step down consistently across pages (the same element has the same size everywhere).
- No more than three text sizes in a card. Avoid `text-xs` for anything the owner needs to read.
- Body line length is about 45–80 characters and line height about 1.5. Headings are tighter.
- Numbers use `tabular-nums`, money is formatted `Rs. 1,234.50`, and units are a quieter weight or colour than the value.
- No orphan words in headings (balance) or paragraphs (pretty). Long names wrap instead of truncating silently.
- Sentence case everywhere; no ALL CAPS paragraphs.

## 4. Colour
- Only token utilities; no hex and no arbitrary colours (lint-enforced).
- Most of the screen is neutral (cream `background`, white `card`, chocolate `foreground`), with rose `primary` kept for the main action, active nav and links.
- `brand` and `cookie` appear only as decoration (hearts, flourishes, chart series), never as text, the focus ring or the background behind white text.
- Pink text on pink surfaces uses `primary-strong`.
- Status colours (`success`, `warning`, `destructive`) always come with text and an icon, use their `-bg` tokens for surfaces, and are used consistently (the same status has the same colour on every page).
- Destructive red-brown and primary rose never appear side by side as look-alikes; destructive is always labelled.
- Contrast pairs are the measured ones from ARCH §7.2. A new pair needs a measured ratio (≥ 4.5:1 text, ≥ 3:1 UI).

## 5. Components and interactive states
- Every control has visible **default, hover, focus-visible, active/pressed, disabled** states, plus **loading**, **error** and **selected** where they apply.
- Focus ring: `ring` token, 2 px + 2 px offset, never removed, and not clipped by `overflow-hidden` parents.
- Disabled looks disabled (reduced contrast plus `cursor-not-allowed`) and always explains why when it's not obvious.
- Buttons are `h-11` (44 px) with a consistent icon-to-label gap; icon placement is consistent (leading icon for actions, trailing only for navigation or external links).
- Inputs are `h-11`, use `input`-token borders (≥ 3:1), show an error state with border, icon and message, and show units as suffixes.
- Cards have the same padding, radius, border and title treatment everywhere. Clickable cards look clickable (hover `accent`, focus ring, the whole card is a target).
- Badges: pill shape, text plus icon, a short label, the same style per meaning.
- Tables: `muted` header, row hover `accent`, comfortable row height, numbers right-aligned, and the actions column consistent.
- Overlays (sheet, dialog, popover, tooltip) are the only elevated layers, with a backdrop for modal ones and consistent widths.
- A pattern repeated more than once is a component or `cva` variant, not copied class strings.

## 6. Iconography and imagery
- Only `lucide-react`, one stroke weight, `size-4` inline and `size-5` in buttons and nav, vertically centred with text.
- One icon means one concept across the app (don't use the same icon for "add stock" and "new recipe" if they're different actions).
- Decorative icons are `aria-hidden`; meaningful icon-only buttons have an accessible name and a 44 px target.
- Cookie images use `next/image` with a fixed aspect ratio and reserved space, consistent radius and `object-cover`, with a branded placeholder when missing.
- The logo is used only through `<BrandLogo>` at the ARCH §7.1 sizes, with clear space around it, never on a busy background, never altered.

## 7. Motion and micro-interactions
- Motion explains a change (a sheet sliding from its edge, a toast entering, an accordion expanding). No motion just for decoration.
- Durations are 150–250 ms with ease-out for entering and ease-in for leaving. Nothing bounces or loops.
- Hover and press feedback is immediate (≤ 100 ms) and subtle (colour or background, not layout shift).
- Everything is wrapped in `motion-safe:` or disabled under `prefers-reduced-motion`; the loading splash pulse respects it.
- Skeletons match the shape of the content they replace and don't shimmer aggressively.

## 8. Consistency across the app
- The same page anatomy everywhere: `PageHeader` (title, short description, primary action on the right on desktop and full width on mobile), then content.
- The same things look the same: money, quantities, dates, status badges, empty states, back links and delete confirmations.
- Spacing, radius and type choices for an element match its siblings on other pages. Compare at least one sibling page before introducing a new treatment.
- Empty states share one layout: logo `lg`, a one-line explanation and the next action.

## 9. Brand and personality
- It feels like HARU: warm cream, chocolate text, rose accents, rounded Fredoka headings, friendly but businesslike.
- Brand flourishes (hearts, cookie illustration colours) are rare and placed in calm areas (login, empty states, 404, splash), never inside dense data.
- Copy tone is warm and plain, never cute at the cost of clarity in money or stock screens.

## 10. Pixel polish
- No double borders where a card meets a table or a separator meets a border.
- No text touching container edges, and no icons misaligned by a pixel against text baselines.
- No layout shift on hover, focus, loading or error (reserve space for error messages and spinners).
- Scrollable regions show the `scroll-shadow-x` affordance and don't clip focus rings.
- Print view (`@media print`): no nav, no buttons, a logo header, black-on-white-safe colours.
