import { TriangleAlert } from "lucide-react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { formatInstant } from "@/lib/dates";
import { Decimal } from "@haru/domain/decimal";
import { formatLKR } from "@haru/domain/money";
import { formatQty } from "@/lib/units";
import type { SheetData } from "../queries";

const piecesNote = (line: SheetData["lines"][number]) =>
  line.unit === "PIECE" && !new Decimal(line.costQty).eq(line.displayQty)
    ? `use ${formatQty(line.costQty, "PIECE")}`
    : null;

/** The sheet as plain text, for sharing (Web Share or the clipboard). */
export function sheetText(sheet: SheetData, showCosts: boolean): string {
  const lines = [
    `HARU Cookies: ${sheet.title}`,
    `${sheet.recipeName}, version ${sheet.versionNumber}`,
    `${sheet.cookies} cookies × ${formatQty(sheet.cookieWeightG, "G")} = ${formatQty(sheet.totalDoughG, "G")} dough`,
    "",
    ...sheet.lines.map((line) => {
      const note = piecesNote(line);
      return `${line.name}: ${formatQty(line.displayQty, line.unit)}${note ? ` (${note})` : ""}`;
    }),
  ];
  if (showCosts) {
    lines.push("", `Ingredient cost: ${formatLKR(sheet.ingredientCost)}`);
    if (sheet.ovenCost !== null) {
      lines.push(`Oven (${sheet.expectedOvenMinutes} min): ${formatLKR(sheet.ovenCost)}`);
    }
    lines.push(`Cost per cookie: ${formatLKR(sheet.costPerCookie)}`);
  }
  return lines.join("\n");
}

/** A printable recipe sheet (ARCH §7.6): A4 on paper, readable on a 360 px phone. */
export function PrintSheet({ sheet, showCosts }: { sheet: SheetData; showCosts: boolean }) {
  return (
    <article
      aria-labelledby="sheet-title"
      className="mx-auto flex max-w-3xl flex-col gap-5 rounded-xl border bg-card p-4 sm:p-8 print:max-w-none print:border-0 print:p-0"
    >
      <header className="flex items-center gap-4 border-b pb-4">
        <BrandLogo variant="mark" size="md" decorative eager />
        <div className="min-w-0">
          <p className="font-heading text-lg font-semibold">HARU Cookies</p>
          <h1 id="sheet-title" className="text-2xl wrap-anywhere sm:text-3xl">
            {sheet.title}
          </h1>
          <p className="wrap-anywhere text-muted-foreground">
            {sheet.recipeName}, version {sheet.versionNumber}
            {sheet.savedAt ? ` · saved ${formatInstant(sheet.savedAt)}` : ""}
          </p>
        </div>
      </header>
      <dl className="grid grid-cols-3 gap-3">
        {[
          ["Cookies", String(sheet.cookies)],
          ["Each", formatQty(sheet.cookieWeightG, "G")],
          ["Total dough", formatQty(sheet.totalDoughG, "G")],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-lg font-bold wrap-anywhere tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <table className="w-full border-collapse">
        <caption className="sr-only">Ingredients</caption>
        <thead>
          <tr className="border-b text-left text-sm text-muted-foreground">
            <th scope="col" className="py-2 pr-2 font-semibold">
              Ingredient
            </th>
            <th scope="col" className="py-2 pl-2 text-right font-semibold">
              Quantity
            </th>
            {showCosts && (
              <th scope="col" className="py-2 pl-2 text-right font-semibold">
                Cost
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {sheet.lines.map((line) => {
            const note = piecesNote(line);
            return (
              <tr key={line.ingredientId} className="break-inside-avoid border-b align-top">
                <th scope="row" className="py-2 pr-2 text-left font-semibold wrap-anywhere">
                  {line.name}
                </th>
                <td className="py-2 pl-2 text-right tabular-nums">
                  {formatQty(line.displayQty, line.unit)}
                  {note && <span className="block text-sm text-muted-foreground">{note}</span>}
                </td>
                {showCosts && (
                  <td className="py-2 pl-2 text-right tabular-nums">
                    {line.lineCost ? formatLKR(line.lineCost) : "No price"}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {showCosts && (
        <section aria-labelledby="sheet-costs" className="flex flex-col gap-2">
          <h2 id="sheet-costs" className="text-lg">
            Costs
          </h2>
          <dl className="grid grid-cols-2 gap-3">
            <div>
              <dt className="text-sm text-muted-foreground">Ingredient cost</dt>
              <dd className="text-lg font-bold tabular-nums">{formatLKR(sheet.ingredientCost)}</dd>
            </div>
            {sheet.ovenCost !== null && (
              <div>
                <dt className="text-sm text-muted-foreground">
                  Oven ({sheet.expectedOvenMinutes} min, estimate)
                </dt>
                <dd className="text-lg font-bold tabular-nums">{formatLKR(sheet.ovenCost)}</dd>
              </div>
            )}
            <div>
              <dt className="text-sm text-muted-foreground">
                {sheet.ovenCost !== null ? "Cost per cookie, with oven" : "Cost per cookie"}
              </dt>
              <dd className="text-lg font-bold tabular-nums">{formatLKR(sheet.costPerCookie)}</dd>
            </div>
          </dl>
          {!sheet.complete && (
            <p className="flex items-start gap-1.5 text-sm font-semibold text-warning">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              Some ingredients have no price, so the costs leave them out.
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            {sheet.savedAt
              ? "Costs as saved. Pieces are costed at whole numbers, rounded up."
              : "At today's prices. Pieces are costed at whole numbers, rounded up."}
          </p>
        </section>
      )}
    </article>
  );
}
