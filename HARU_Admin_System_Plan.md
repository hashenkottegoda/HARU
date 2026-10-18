# HARU Cookie Business — Admin System Plan

## 1. Project Scope

Build a private, responsive web application to manage:

- Raw ingredient inventory and purchase prices.
- Cookie types and their standard recipes.
- Custom recipe calculations for different cookie sizes and quantities.
- Baking sessions, production quantities and oven costs.
- Estimated and actual cost per cookie.
- Historical records and reports.

**Not included in the first version:** customer storefront, online ordering, payment gateway, packaging management, and monthly financial management. The database will be designed to support these later.

## 2. Technology Stack

| Component | Technology |
|---|---|
| Frontend and backend | Next.js + TypeScript |
| UI and styling | Tailwind CSS + shadcn/ui |
| Database | PostgreSQL |
| Authentication | Secure admin login |
| Forms and validation | React Hook Form + Zod |
| Database access | Prisma ORM or equivalent typed access |
| Testing | Vitest + Playwright |
| Hosting | Decided later |

The application will use a modular architecture, with separate modules for inventory, recipes, recipe calculations, baking and reporting.

## 3. Admin Dashboard

The dashboard will show:

- Total raw ingredients and low-stock alerts.
- Current estimated ingredient value.
- Number of baking sessions and cookies produced.
- Recently recorded baking sessions.
- Estimated production cost per cookie by type.
- Quick actions to add stock, calculate a recipe or record a baking session.

## 4. Raw Ingredient Inventory

### A. Ingredient Manager

Admins can create and edit ingredients such as butter, flour, vanilla, chocolate chips and cocoa powder.

Each ingredient will have:

- Name and category.
- Base measurement unit: g, ml or piece.
- Current stock and low-stock threshold.
- Optional supplier and notes.

Each ingredient can have multiple saved purchase options, such as 200 g, 500 g or 1 kg packs, each with its own latest known price.

The system will distinguish the ingredient itself from the pack sizes in which it is purchased.

### B. Stock Purchases

Whenever ingredients are purchased, the admin records:

1. Ingredient purchased.
2. Saved pack size, or a new pack size if needed.
3. Number of packs bought.
4. Price per pack, with confirmation of the saved price.
5. Whether the price has changed.

The system records the purchase and increases available stock in the ingredient's base unit. It preserves the price and pack size used for every historical purchase.

The current stock cost is calculated using the **weighted-average cost** of remaining stock. The system also records purchases, baking consumption, waste and manual adjustments in an auditable stock movement ledger.

## 5. Cookie and Recipe Manager

Admins can create cookie types such as Classic Chocolate Chip, Double Chocolate, Blueberry & White Chocolate, and Coffee Chocolate Chip.

Each cookie type will have:

- Name, description and optional image.
- Standard recipe and recipe version.
- Ingredient quantities and measurement units.
- Estimated dough weight, calculated by summing ingredient quantities.
- A field for the actual measured dough weight.
- An option to use the estimated weight when actual measurement is unavailable.
- Expected yield and standard raw cookie weight.
- Estimated ingredient cost for the complete recipe.
- Estimated ingredient cost per gram and per cookie.

Eggs and similar countable ingredients are recorded as whole pieces in the original recipe. Recipe changes create new versions instead of overwriting recipes used in historical baking records.

## 6. Custom Recipe Calculator

The admin selects **one cookie type per calculation** and enters:

- Cookie type.
- Number of cookies planned.
- Raw dough weight per cookie.

The system calculates the total dough required and scales the standard recipe proportionally.

**Example:** A standard recipe yields 600 g of dough. You want 12 cookies weighing 50 g each.

Total required dough = 12 × 50 g = 600 g.

If you instead want 12 cookies of 70 g each, the system scales every ingredient by the factor 840 / 600 = 1.4.

The output includes:

- Total dough required.
- Ingredient quantities for the custom recipe.
- Estimated ingredient cost per cookie.
- Total estimated ingredient cost.
- Stock availability warnings.
- A printable or shareable recipe sheet.

For countable ingredients such as eggs, the recipe can display fractional quantities (for example, 1.4 eggs), while estimated cost uses the rounded-up whole count (2 eggs). The admin decides how to handle the fractional amount in practice.

The calculator does not deduct inventory because calculating a recipe does not mean that baking has occurred. Calculations can be temporary or saved for later reuse.

## 7. Baking Manager

Each baking session records the production performed on a particular date.

The admin can add multiple cookie types to one session, specifying for each:

- Cookie type and recipe version.
- Raw dough weight per cookie.
- Number of cookies produced.
- Saleable yield and waste, where applicable.

The session also records:

- Baking date.
- Total oven operating time.
- Optional temperature, preheating time and notes.
- Ingredient costs.
- Total oven cost.
- Estimated production cost per cookie type.
- Total production cost and cost per cookie.

### Oven cost

The oven rate is **Rs. 150 per hour**.

Oven cost = oven operating hours × Rs. 150.

When several cookie types are baked in the same session, oven cost is allocated according to each type's share of the total raw dough weight. If only one cookie type is baked, it receives the full oven cost. Separate oven runs can be recorded separately in a future enhancement if more precise allocation is needed.

### Inventory updates

When a baking session is confirmed:

1. The system calculates ingredient consumption from the selected recipe versions and quantities.
2. It checks that sufficient stock is available.
3. It records the ingredient deductions.
4. It records the finished cookie quantities and actual yield.
5. It saves the batch cost and per-cookie cost.
6. It prevents accidental duplicate deductions.

Draft or cancelled sessions will not consume stock. Confirmed sessions will have an auditable correction process.

## 8. Costing and Reports

The system will distinguish between estimated and actual production costs.

Reports will include:

- Ingredient cost per recipe.
- Cost per cookie by type and raw weight.
- Total cost per baking session.
- Oven cost per session and per cookie.
- Ingredient consumption and remaining stock.
- Production quantities and waste.
- Historical costs and price changes.
- Estimated versus actual production costs.

Ingredient costs, oven costs and other future costs will be stored separately so packaging, stickers, sealing, delivery and payment fees can be included later.

## 9. Database Design

Initial tables:

| Table | Purpose |
|---|---|
| `ingredients` | Ingredient definitions and base units |
| `purchase_options` | Saved pack sizes and latest known prices per ingredient |
| `ingredient_purchases` | Purchase quantities, pack sizes and prices paid |
| `stock_movements` | Auditable inventory ledger |
| `recipes` | Cookie recipe identities |
| `recipe_versions` | Versioned recipes and expected yields |
| `recipe_ingredients` | Ingredient quantities per recipe version |
| `recipe_calculations` | Saved custom recipe calculations |
| `baking_sessions` | Date, oven time and session-level details |
| `baking_session_items` | Cookie type, weight, quantity and yield |
| `baking_consumption` | Ingredient consumption per batch |
| `cost_snapshots` | Historical ingredient, oven and unit costs |

Future extensions will include `products`, `packaging_materials`, `orders`, `order_items`, `payments`, `expenses`, and `monthly_financial_summaries`. These will connect to the existing inventory and baking records.

## 10. Responsive Design Requirements

The application will have one codebase and adapt its layout to four general screen categories, with fluid sizing between breakpoints.

- **Mobile:** compact navigation, stacked forms, touch-friendly controls and summary cards.
- **Tablet:** wider forms, two-column layouts where useful, and collapsible navigation.
- **Laptop:** persistent sidebar, wider tables, multi-column forms and dashboard summaries.
- **Desktop:** expanded dashboard, wider reports and more information visible together.

The goal is compatibility across screen sizes, not merely shrinking the desktop design. Core workflows must remain usable without accidental horizontal scrolling, clipped controls or unreadable text. The application will be tested at narrow phone, tablet, laptop and large desktop sizes.

## 11. Security and Reliability

- Secure admin authentication and server-side authorization.
- All costs, stock changes and calculations validated on the server.
- Database transactions for purchases and baking confirmations.
- Recipe versions and historical cost snapshots.
- Audit trail for stock movements and corrections.
- Automated tests for costing, recipe scaling, inventory deductions and duplicate submissions.
- Database backup and recovery requirements before production launch.

## 12. Development Order

1. Database schema, authentication and responsive layout.
2. Ingredient manager and purchase/stock tracking.
3. Cookie and recipe manager.
4. Custom recipe calculator.
5. Baking manager and automatic inventory deductions.
6. Costing reports, validation and testing.
7. Hosting and production deployment, decided later.

**First-release success criteria:** HARU can record ingredient purchases, maintain accurate stock, create recipes, calculate scaled recipes, record multi-cookie baking sessions and see reliable estimated production costs per cookie — all from a phone or computer.

## 13. Confirmed Business Rules

- Currency: Sri Lankan rupees (LKR / Rs.).
- Ingredient stock costing: weighted-average cost.
- Purchases: select a saved pack size and enter the number of packs; add a new pack size when needed.
- Recipe dough weight: calculate an estimate from ingredient quantities, ask for measured weight, and allow the estimate to be used if measurement is skipped.
- Eggs: record stock as whole pieces; display fractional recipe quantities when scaling, but round up for estimated egg cost.
- Oven rate: Rs. 150 per hour.
- Oven allocation across cookie types in one session: proportional to each type's total raw dough weight.
- Yield costing: divide total production cost by the total number of cookies produced; record waste separately.
- Stock deduction: only when a baking session is confirmed.
- Custom recipe calculations: allow both temporary calculations and saved calculations.
- Future customer ordering, packaging, payment and monthly finance features are out of scope for the first release but must be supported by the database design.
