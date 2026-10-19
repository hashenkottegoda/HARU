/** The reports (plan §8), in the order of the reports page. */
export const REPORTS = [
  {
    slug: "recipe-costs",
    title: "Ingredient cost per recipe",
    summary: "Every recipe version costed at today's prices, per batch and per cookie.",
  },
  {
    slug: "cookie-costs",
    title: "Cost per cookie by type and weight",
    summary: "What each cookie actually cost in confirmed sessions, by cookie type and weight.",
  },
  {
    slug: "session-costs",
    title: "Total cost per baking session",
    summary: "Ingredients, oven and total cost of each session, and per cookie.",
  },
  {
    slug: "oven-costs",
    title: "Oven cost per session and per cookie",
    summary: "Oven time, rate and cost of each session.",
  },
  {
    slug: "consumption",
    title: "Ingredient consumption and remaining stock",
    summary: "What baking and waste used of each ingredient, and what is left.",
  },
  {
    slug: "production",
    title: "Production quantities and waste",
    summary: "Cookies produced, wasted and saleable, against the expected yield.",
  },
  {
    slug: "price-history",
    title: "Historical costs and price changes",
    summary: "Purchase prices over time and every change of an ingredient's average cost.",
  },
  {
    slug: "estimated-vs-actual",
    title: "Estimated vs actual production cost",
    summary: "Each session item's last estimate against its actual cost, and by cookie type.",
  },
] as const;

export type ReportSlug = (typeof REPORTS)[number]["slug"];

export function reportTitle(slug: ReportSlug): string {
  return REPORTS.find((report) => report.slug === slug)?.title ?? "Report";
}
