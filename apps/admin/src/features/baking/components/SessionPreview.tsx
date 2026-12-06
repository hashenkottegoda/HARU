"use client";

import { TriangleAlert } from "lucide-react";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { Stat } from "@/components/data/Stat";
import { stockShortages } from "@/features/calculator/scale.calc";
import { Decimal } from "@haru/domain/decimal";
import { formatLKR } from "@haru/domain/money";
import { formatQty, type BaseUnit } from "@/lib/units";
import type { EditorVersion } from "../queries";
import { ovenTimeSchema, sessionItemSchema } from "../schemas";
import { estimateSession } from "../session.calc";

type PreviewItem = {
  recipeVersionId: string;
  cookieWeightG: string;
  cookiesProduced: string;
  wasteCount?: string;
};

type Row = {
  key: string;
  label: string;
  doughG: string;
  ingredientCost: Decimal;
  ovenCost: Decimal;
  totalCost: Decimal;
  costPerCookie: Decimal;
  costPerSaleable: Decimal | null;
  complete: boolean;
};

const lkr = (value: Decimal | null) => (value === null ? "—" : formatLKR(value));

const columns: Column<Row>[] = [
  {
    key: "type",
    header: "Cookie type",
    cell: (row) => <span className="wrap-anywhere">{row.label}</span>,
  },
  { key: "dough", header: "Raw dough", numeric: true, cell: (row) => formatQty(row.doughG, "G") },
  {
    key: "ingredients",
    header: "Ingredients",
    numeric: true,
    cell: (row) => (
      <span className="inline-flex items-center justify-end gap-1">
        {formatLKR(row.ingredientCost)}
        {!row.complete && (
          <>
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning" />
            <span className="sr-only">(some ingredients have no price)</span>
          </>
        )}
      </span>
    ),
  },
  { key: "oven", header: "Oven share", numeric: true, cell: (row) => formatLKR(row.ovenCost) },
  { key: "total", header: "Total", numeric: true, cell: (row) => formatLKR(row.totalCost) },
  {
    key: "perCookie",
    header: "Per cookie",
    numeric: true,
    cell: (row) => formatLKR(row.costPerCookie),
  },
  {
    key: "perSaleable",
    header: "Per saleable cookie",
    numeric: true,
    cell: (row) => lkr(row.costPerSaleable),
  },
];

/**
 * The draft's estimate, live, with the same calc the server uses when it saves (§4.9, §4.10).
 * Stock warnings compare what confirming would deduct with stock now; they never block a draft.
 */
export function SessionPreview({
  versions,
  stock,
  ovenRate,
  ovenHours,
  ovenMinutes,
  items,
}: {
  versions: readonly EditorVersion[];
  stock: Readonly<Record<string, string>>;
  ovenRate: string;
  ovenHours: string;
  ovenMinutes: string;
  items: readonly PreviewItem[];
}) {
  const byId = new Map(versions.map((version) => [version.id, version]));
  const oven = ovenTimeSchema.safeParse({ ovenHours, ovenMinutes });
  const parsed = items.map((item) => sessionItemSchema.safeParse(item));
  const ready =
    oven.success &&
    parsed.length > 0 &&
    parsed.every((result) => result.success && byId.has(result.data.recipeVersionId));

  if (!ready) {
    return (
      <p className="text-muted-foreground">
        Choose each cookie type and enter its weight and cookies produced, with the oven time, to
        see the estimate.
      </p>
    );
  }
  const inputs = parsed.flatMap((result) => {
    const version = result.success ? byId.get(result.data.recipeVersionId) : undefined;
    return result.success && version ? [{ item: result.data, version }] : [];
  });
  const estimate = estimateSession({
    items: inputs.map(({ item, version }) => ({
      lines: version.lines.map((line) => ({
        ingredientId: line.ingredientId,
        unit: line.baseUnit,
        qty: new Decimal(line.qty),
        unitCost: line.unitCost === null ? null : new Decimal(line.unitCost),
      })),
      baseDoughG: new Decimal(version.baseDoughG),
      cookieWeightG: new Decimal(item.cookieWeightG),
      cookiesProduced: item.cookiesProduced,
      wasteCount: item.wasteCount,
    })),
    ovenMinutes: oven.data,
    ovenRate: new Decimal(ovenRate),
  });
  const rows: Row[] = estimate.items.map((result, index) => {
    const version = inputs[index]?.version;
    return {
      key: String(index),
      label: version ? `${version.recipeName} · v${version.versionNumber}` : "",
      doughG: result.totalDoughG.toFixed(),
      ingredientCost: result.ingredientCost,
      ovenCost: result.ovenCost,
      totalCost: result.totalCost,
      costPerCookie: result.costPerCookie,
      costPerSaleable: result.costPerSaleable,
      complete: result.complete,
    };
  });
  // Required = Σ deducted quantity across lines and items, against stock now (§4.8).
  const ingredients = new Map(
    versions.flatMap((version) =>
      version.lines.map((line) => [line.ingredientId, { name: line.name, unit: line.baseUnit }]),
    ),
  );
  const shortages = stockShortages(
    estimate.items.flatMap((item) => item.lines),
    new Map(Object.entries(stock).map(([id, qty]) => [id, new Decimal(qty)])),
  );
  const totalDough = estimate.items.reduce(
    (sum, item) => sum.plus(item.totalDoughG),
    new Decimal(0),
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* Announced politely when the numbers change (ARCH §7.5). */}
      <dl aria-live="polite" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Raw dough" value={formatQty(totalDough, "G")} />
        <Stat label="Cookies produced" value={String(estimate.totalCookies)} />
        <Stat label="Saleable" value={String(estimate.saleableCount)} />
        <Stat label="Ingredient cost" value={formatLKR(estimate.ingredientCost)} />
        <Stat label="Oven cost" value={formatLKR(estimate.ovenCost)} />
        <Stat label="Total cost" value={formatLKR(estimate.totalCost)} />
        <Stat label="Cost per cookie" value={formatLKR(estimate.costPerCookie)} />
        <Stat label="Cost per saleable cookie" value={lkr(estimate.costPerSaleable)} />
      </dl>
      {!estimate.complete && (
        <p className="flex items-start gap-2 rounded-lg bg-warning-bg px-4 py-3 font-semibold text-warning">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          Some ingredients have no price, so the costs leave them out.
        </p>
      )}
      {shortages.length > 0 && (
        <div className="rounded-lg bg-warning-bg px-4 py-3 text-warning">
          <p className="flex items-start gap-2 font-semibold">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
            Not enough stock to confirm this session yet. You can still save the draft.
          </p>
          <ul className="mt-2 list-disc pl-7">
            {shortages.map((shortage) => {
              const ingredient = ingredients.get(shortage.ingredientId);
              const unit: BaseUnit = ingredient?.unit ?? "G";
              return (
                <li key={shortage.ingredientId} className="wrap-anywhere">
                  {ingredient?.name ?? "An ingredient"}: short by{" "}
                  {formatQty(shortage.shortBy, unit)} (needs {formatQty(shortage.required, unit)},
                  in stock {formatQty(shortage.available, unit)})
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <ResponsiveTable
        caption="Estimate per cookie type"
        columns={columns}
        rows={rows}
        getRowKey={(row) => row.key}
      />
      <p className="text-sm text-muted-foreground">
        Estimated at today&apos;s ingredient prices and this session&apos;s oven rate of{" "}
        {formatLKR(ovenRate)} per hour. The oven cost is shared by raw dough weight. Pieces are
        costed at whole numbers, rounded up.
      </p>
    </div>
  );
}
