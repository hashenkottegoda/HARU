"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Printer, TriangleAlert } from "lucide-react";
import { CostSourceBadge } from "@/components/data/CostSourceBadge";
import { Stat } from "@/components/data/Stat";
import { FormField } from "@/components/forms/FormField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { recipeCostSource } from "@/features/recipes/recipe.calc";
import { Decimal } from "@haru/domain/decimal";
import { formatLKR } from "@haru/domain/money";
import { formatQty } from "@/lib/units";
import type { CalculatorData, CalculatorRecipe } from "../queries";
import { estimatedTotal, scaleRecipe, stockShortages } from "../scale.calc";
import { calculatorInputSchema, expectedOvenMinutesField } from "../schemas";
import { SaveCalculationForm } from "./SaveCalculationForm";
import { ScaledLinesTable, type ScaledLineRow } from "./ScaledLinesTable";

type CalculatorProps = CalculatorData & {
  /** From the URL, so a calculation can be reloaded, shared or printed. */
  initialCookies?: string;
  initialWeight?: string;
  initialOven?: string;
};

/** Choose a cookie type and version (navigates), then scale it live (never touches stock). */
export function Calculator({
  cookieTypes,
  versions,
  recipe,
  initialCookies,
  initialWeight,
  initialOven,
  ovenRate,
}: CalculatorProps) {
  const router = useRouter();
  const go = (params: Record<string, string>) =>
    router.push(`/calculator?${new URLSearchParams(params).toString()}`, { scroll: false });

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="cookie-type">Cookie type</Label>
          <NativeSelect
            id="cookie-type"
            value={recipe?.recipeId ?? ""}
            onChange={(event) => go(event.target.value ? { type: event.target.value } : {})}
          >
            <option value="">Choose a cookie type</option>
            {cookieTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        {recipe && (
          <div className="flex min-w-0 flex-col gap-2">
            <Label htmlFor="recipe-version">Recipe version</Label>
            <NativeSelect
              id="recipe-version"
              value={recipe.versionId}
              onChange={(event) => go({ type: recipe.recipeId, version: event.target.value })}
            >
              {versions.map((version) => (
                <option key={version.id} value={version.id}>
                  Version {version.versionNumber}
                  {version.isCurrent ? " (current)" : ""}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
      </div>
      {recipe && (
        // A new version starts from its own defaults unless the URL gave cookies and weight.
        <Scaler
          key={recipe.versionId}
          recipe={recipe}
          initialCookies={initialCookies ?? String(recipe.expectedYield)}
          initialWeight={initialWeight ?? recipe.standardCookieWeightG}
          initialOven={initialOven ?? ""}
          ovenRate={ovenRate}
        />
      )}
    </div>
  );
}

function Scaler({
  recipe,
  initialCookies,
  initialWeight,
  initialOven,
  ovenRate,
}: {
  recipe: CalculatorRecipe;
  initialCookies: string;
  initialWeight: string;
  initialOven: string;
  ovenRate: string;
}) {
  const [cookies, setCookies] = useState(initialCookies);
  const [weight, setWeight] = useState(initialWeight);
  const [oven, setOven] = useState(initialOven);

  const query = (next: { cookies: string; weight: string; oven: string }) =>
    new URLSearchParams({
      type: recipe.recipeId,
      version: recipe.versionId,
      cookies: next.cookies,
      weight: next.weight,
      ...(next.oven.trim() && { oven: next.oven.trim() }),
    }).toString();
  // Keep the URL in step without a server round trip, so reload, share and print keep the numbers.
  function remember(next: { cookies: string; weight: string; oven: string }) {
    window.history.replaceState(null, "", `/calculator?${query(next)}`);
  }

  const parsed = calculatorInputSchema.safeParse({ cookies, cookieWeightG: weight });
  const fieldError = (field: "cookies" | "cookieWeightG") =>
    parsed.success ? undefined : parsed.error.issues.find((i) => i.path[0] === field)?.message;

  const result = parsed.success
    ? scaleRecipe({
        lines: recipe.lines.map((line) => ({
          ingredientId: line.ingredientId,
          unit: line.baseUnit,
          qty: new Decimal(line.qty),
          unitCost: line.unitCost === null ? null : new Decimal(line.unitCost),
        })),
        baseDoughG: new Decimal(recipe.baseDoughG),
        cookies: parsed.data.cookies,
        cookieWeightG: new Decimal(parsed.data.cookieWeightG),
      })
    : null;
  const ovenMinutes = expectedOvenMinutesField.safeParse(oven);
  const total =
    result && parsed.success
      ? estimatedTotal({
          ingredientCost: result.ingredientCost,
          cookies: parsed.data.cookies,
          ovenMinutes: ovenMinutes.success ? ovenMinutes.data : null,
          ovenRate: new Decimal(ovenRate),
        })
      : null;
  const shortages = result
    ? stockShortages(
        result.lines,
        new Map(recipe.lines.map((line) => [line.ingredientId, new Decimal(line.stockQty)])),
      )
    : [];
  const shortBy = new Map(shortages.map((s) => [s.ingredientId, s.shortBy]));
  const rows: ScaledLineRow[] = result
    ? result.lines.map((line, index) => {
        const source = recipe.lines[index];
        return {
          ingredientId: line.ingredientId,
          name: source?.name ?? "",
          baseUnit: line.unit,
          displayQty: line.displayQty,
          costQty: line.costQty,
          unitCost: source?.unitCost ?? null,
          lineCost: line.lineCost,
          shortBy: shortBy.get(line.ingredientId) ?? null,
        };
      })
    : [];

  return (
    <>
      <div className="grid gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2">
        <FormField id="cookies" label="Cookies planned" error={fieldError("cookies")}>
          {(control) => (
            <Input
              {...control}
              value={cookies}
              onChange={(event) => {
                setCookies(event.target.value);
                remember({ cookies: event.target.value, weight, oven });
              }}
              inputMode="numeric"
              autoComplete="off"
              className="max-w-40 text-right tabular-nums"
            />
          )}
        </FormField>
        <FormField
          id="cookieWeightG"
          label="Raw weight per cookie (g)"
          description={`The recipe's standard is ${formatQty(recipe.standardCookieWeightG, "G")}.`}
          error={fieldError("cookieWeightG")}
        >
          {(control) => (
            <Input
              {...control}
              value={weight}
              onChange={(event) => {
                setWeight(event.target.value);
                remember({ cookies, weight: event.target.value, oven });
              }}
              inputMode="decimal"
              autoComplete="off"
              className="max-w-40 text-right tabular-nums"
            />
          )}
        </FormField>
        <FormField
          id="expectedOvenMinutes"
          label="Expected oven time (minutes)"
          optional
          description={`Adds an oven estimate at ${formatLKR(ovenRate)} per hour. Leave it empty to cost ingredients only.`}
          error={ovenMinutes.success ? undefined : ovenMinutes.error.issues[0]?.message}
        >
          {(control) => (
            <Input
              {...control}
              value={oven}
              onChange={(event) => {
                setOven(event.target.value);
                remember({ cookies, weight, oven: event.target.value });
              }}
              inputMode="numeric"
              autoComplete="off"
              className="max-w-40 text-right tabular-nums"
            />
          )}
        </FormField>
      </div>

      <section aria-labelledby="result-heading" className="flex min-w-0 flex-col gap-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 id="result-heading" className="min-w-0 text-xl wrap-anywhere">
            {recipe.recipeName}, version {recipe.versionNumber}
          </h2>
          {result && (
            <CostSourceBadge
              source={recipeCostSource(recipe.lines.map((line) => line.costSource))}
            />
          )}
        </div>
        {result ? (
          <>
            {/* Announced politely when the numbers change (ARCH §7.5). */}
            <dl aria-live="polite" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Total dough" value={formatQty(result.totalDoughG, "G")} />
              <Stat label="Factor" value={result.factor.toFixed(4, Decimal.ROUND_HALF_UP)} />
              <Stat label="Ingredient cost" value={formatLKR(result.ingredientCost)} />
              {total?.ovenCost && (
                <Stat label="Oven cost (estimate)" value={formatLKR(total.ovenCost)} />
              )}
              <Stat
                label={total?.ovenCost ? "Cost per cookie, with oven" : "Cost per cookie"}
                value={formatLKR(total?.costPerCookie ?? result.costPerCookie)}
              />
            </dl>
            {!result.complete && (
              <p className="flex items-start gap-2 rounded-lg bg-warning-bg px-4 py-3 font-semibold text-warning">
                <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                Some ingredients have no price, so the costs leave them out.
              </p>
            )}
            {shortages.length > 0 && (
              <p className="flex items-start gap-2 rounded-lg bg-warning-bg px-4 py-3 font-semibold text-warning">
                <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                {shortages.length === 1
                  ? "1 ingredient is short in stock."
                  : `${shortages.length} ingredients are short in stock.`}{" "}
                This is only a warning: the calculator never changes stock.
              </p>
            )}
            <ScaledLinesTable rows={rows} />
            <p className="text-sm text-muted-foreground">
              Costs use today&apos;s ingredient prices. Pieces are costed at whole numbers, rounded
              up.
            </p>
            <div>
              <Button asChild variant="outline">
                <Link href={`/calculator/print?${query({ cookies, weight, oven })}`}>
                  <Printer aria-hidden="true" />
                  Print or share
                </Link>
              </Button>
            </div>
            <SaveCalculationForm
              recipeVersionId={recipe.versionId}
              cookies={cookies}
              cookieWeightG={weight}
              expectedOvenMinutes={oven}
            />
          </>
        ) : (
          <p className="text-muted-foreground">
            Enter the number of cookies and the weight per cookie to see the results.
          </p>
        )}
      </section>
    </>
  );
}
