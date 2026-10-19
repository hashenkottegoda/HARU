import { z } from "zod";
import { isIsoDay } from "@/lib/dates";

// Report filters come from the URL (?from=&to=): bad values fall back to "all time" (M10).

const filterDay = z.string().refine(isIsoDay).optional().catch(undefined);

/** An inclusive day range. A range given backwards is read the right way round. */
export const reportRangeSchema = z
  .object({ from: filterDay, to: filterDay })
  .transform((range) =>
    range.from && range.to && range.from > range.to ? { from: range.to, to: range.from } : range,
  );
export type ReportRange = z.output<typeof reportRangeSchema>;

/** The price history report can be narrowed to one ingredient. */
export const priceHistoryFiltersSchema = z
  .object({
    from: filterDay,
    to: filterDay,
    ingredient: z.uuid().optional().catch(undefined),
  })
  .transform(({ ingredient, ...range }) => ({
    ...reportRangeSchema.parse(range),
    ingredient,
  }));
export type PriceHistoryFilters = z.output<typeof priceHistoryFiltersSchema>;
