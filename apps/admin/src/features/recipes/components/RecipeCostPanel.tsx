import { TriangleAlert } from "lucide-react";
import type { UnitCostSource } from "@/features/inventory/stock.calc";
import { Decimal, parseDecimal, type Decimal as DecimalValue } from "@haru/domain/decimal";
import { formatLKR } from "@haru/domain/money";
import {
  baseQtyFromInput,
  formatQty,
  formatUnitCost,
  type BaseUnit,
  type InputUnit,
} from "@/lib/units";
import {
  baseDough,
  costPerCookie,
  estimatedDough,
  recipeCost,
  recipeCostSource,
} from "../recipe.calc";
import { CostSourceBadge } from "@/components/data/CostSourceBadge";

export type EditorIngredient = {
  id: string;
  name: string;
  baseUnit: BaseUnit;
  gramsPerUnit: string;
  /** Today's estimate unit cost (§4.6); null when the ingredient has no price. */
  unitCost: string | null;
  costSource: UnitCostSource;
  /** Only in an old version's lines: it must be removed before saving (D-37). */
  archived?: boolean;
};

type FormLine = { ingredientId?: string; qty?: string; unit?: InputUnit };

/**
 * The editor's live preview (§4.7) from what is typed so far. Lines whose quantity doesn't parse
 * yet count as 0. The server recomputes everything when the recipe is saved and read (ARCH §9).
 */
export function liveEstimate(input: {
  lines: readonly FormLine[];
  byId: ReadonlyMap<string, EditorIngredient>;
  measuredDoughG: string;
  standardCookieWeightG: string;
}) {
  const lines = input.lines.map((line) => {
    const ingredient = input.byId.get(line.ingredientId ?? "");
    const base = line.unit ? baseQtyFromInput(line.qty ?? "", line.unit) : null;
    const qty = ingredient && base ? new Decimal(base) : null;
    const unitCost = ingredient?.unitCost ? new Decimal(ingredient.unitCost) : null;
    return {
      ingredient,
      qty,
      unitCost,
      lineCost: qty && unitCost ? qty.times(unitCost) : null,
    };
  });
  const counted = lines.flatMap((line) =>
    line.ingredient && line.qty ? [{ ...line, ingredient: line.ingredient, qty: line.qty }] : [],
  );
  const estimatedDoughG = estimatedDough(
    counted.map((line) => ({
      qty: line.qty,
      gramsPerUnit: new Decimal(line.ingredient.gramsPerUnit),
    })),
  );
  const measuredDoughG = parseDecimal(input.measuredDoughG, { maxDp: 4, positive: true });
  const standardCookieWeightG = parseDecimal(input.standardCookieWeightG, {
    maxDp: 4,
    positive: true,
  });
  const baseDoughG = baseDough({ estimatedDoughG, measuredDoughG });
  const cost = recipeCost(counted);
  // Cost per gram needs only the dough weight; per cookie also needs the cookie weight.
  const per = baseDoughG.gt(0)
    ? costPerCookie({
        recipeCost: cost.total,
        baseDoughG,
        standardCookieWeightG: standardCookieWeightG ?? new Decimal(0),
      })
    : null;
  return {
    lines,
    estimatedDoughG,
    baseDoughG,
    usesMeasuredDough: measuredDoughG !== null,
    standardCookieWeightG,
    recipeCost: cost.total,
    complete: cost.complete && lines.every((line) => line.ingredient?.unitCost),
    source: recipeCostSource(lines.map((line) => line.ingredient?.costSource ?? "NONE")),
    perGram: per?.perGram ?? null,
    perCookie: standardCookieWeightG ? (per?.perCookie ?? null) : null,
  };
}
export type LiveEstimate = ReturnType<typeof liveEstimate>;

/** A line's cost, or a "no price" warning (icon and text, never colour alone). */
export function LineCost({ lineCost, priced }: { lineCost: DecimalValue | null; priced: boolean }) {
  if (!priced) {
    return (
      <span className="inline-flex items-center gap-1 text-sm font-semibold text-warning">
        <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
        No price
      </span>
    );
  }
  return (
    <span className="text-sm text-muted-foreground tabular-nums">
      {lineCost ? formatLKR(lineCost) : "—"}
    </span>
  );
}

/** Estimated dough, base dough used, recipe cost, cost per gram and per cookie (§4.7). */
export function RecipeCostPanel({ estimate }: { estimate: LiveEstimate }) {
  const rows: [string, string][] = [
    ["Estimated dough", formatQty(estimate.estimatedDoughG, "G")],
    [
      estimate.usesMeasuredDough ? "Base dough (measured)" : "Base dough (using estimate)",
      formatQty(estimate.baseDoughG, "G"),
    ],
    ["Recipe cost", formatLKR(estimate.recipeCost)],
    [
      "Cost per gram",
      estimate.perGram
        ? `${formatLKR(estimate.perGram)} (${formatUnitCost(estimate.perGram, "G")})`
        : "—",
    ],
    ["Cost per cookie", estimate.perCookie ? formatLKR(estimate.perCookie) : "—"],
  ];
  return (
    <section
      aria-labelledby="estimate-heading"
      className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="estimate-heading" className="text-lg">
          Estimate
        </h2>
        {estimate.lines.length > 0 && <CostSourceBadge source={estimate.source} />}
      </div>
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right font-semibold wrap-anywhere tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {!estimate.complete && estimate.lines.length > 0 && (
        <p className="flex items-start gap-1.5 text-sm font-semibold text-warning">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          Some ingredients have no price, so the costs leave them out.
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        At today&apos;s prices. Saving recalculates everything on the server.
      </p>
    </section>
  );
}
