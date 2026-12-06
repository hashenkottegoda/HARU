import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CookingPot, Printer, RefreshCw, TriangleAlert } from "lucide-react";
import { ArchivedBadge } from "@/components/data/ArchivedBadge";
import { Stat } from "@/components/data/Stat";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { ArchiveCalculationButton } from "@/features/calculator/components/ArchiveCalculationButton";
import { calculationLabel } from "@/features/calculator/components/SavedCalculationList";
import { ScaledLinesTable } from "@/features/calculator/components/ScaledLinesTable";
import { getCalculation } from "@/features/calculator/queries";
import { calculationIdSchema } from "@/features/calculator/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { formatInstant } from "@/lib/dates";
import { Decimal } from "@haru/domain/decimal";
import { formatLKR } from "@haru/domain/money";
import { formatQty } from "@/lib/units";

export const metadata: Metadata = { title: "Saved calculation" };

/** A saved calculation exactly as it was saved (D-40). Recalculating opens a new temporary one. */
export default async function SavedCalculationPage({ params }: PageProps<"/calculator/[id]">) {
  await requireAdmin();
  const id = calculationIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const calculation = await getCalculation(id.data);
  if (!calculation) notFound();
  const label = calculationLabel(calculation);
  const recalculate = new URLSearchParams({
    type: calculation.recipeId,
    version: calculation.recipeVersionId,
    cookies: String(calculation.cookies),
    weight: calculation.cookieWeightG,
    ...(calculation.expectedOvenMinutes !== null && {
      oven: String(calculation.expectedOvenMinutes),
    }),
  });

  return (
    <>
      <BackLink href="/calculator/saved">Saved calculations</BackLink>
      <PageHeader
        title={label}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            {calculation.recipeName}, version {calculation.versionNumber} · saved{" "}
            {formatInstant(calculation.createdAt)} by {calculation.createdByName}
            {calculation.archived && <ArchivedBadge />}
          </span>
        }
        actions={
          <>
            {!calculation.typeArchived && (
              <Button asChild>
                <Link href={`/calculator?${recalculate.toString()}`}>
                  <RefreshCw aria-hidden="true" />
                  Recalculate with current prices
                </Link>
              </Button>
            )}
            {!calculation.typeArchived && (
              <Button asChild variant="outline">
                <Link href={`/baking/new?calculation=${calculation.id}`}>
                  <CookingPot aria-hidden="true" />
                  Start a baking session
                </Link>
              </Button>
            )}
            <Button asChild variant="outline">
              <Link href={`/calculator/${calculation.id}/print`}>
                <Printer aria-hidden="true" />
                Print or share
              </Link>
            </Button>
            <ArchiveCalculationButton
              calculationId={calculation.id}
              label={label}
              archived={calculation.archived}
            />
          </>
        }
      />
      <p className="mb-6 text-muted-foreground">
        These are the costs when it was saved; they don&apos;t change when prices change.
        Recalculating opens a new calculation and leaves this one as it is.
        {calculation.typeArchived
          ? " This cookie type is now archived: restore it to recalculate."
          : calculation.versionArchived &&
            " This recipe version is now archived, so recalculating uses the current version."}
      </p>
      <dl className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Cookies" value={String(calculation.cookies)} />
        <Stat label="Weight per cookie" value={formatQty(calculation.cookieWeightG, "G")} />
        <Stat label="Total dough" value={formatQty(calculation.totalDoughG, "G")} />
        <Stat
          label="Factor"
          value={new Decimal(calculation.factor).toFixed(4, Decimal.ROUND_HALF_UP)}
        />
        <Stat label="Ingredient cost" value={formatLKR(calculation.ingredientCost)} />
        {calculation.ovenCost !== null && (
          <Stat
            label={`Oven cost (${calculation.expectedOvenMinutes} min, estimate)`}
            value={formatLKR(calculation.ovenCost)}
          />
        )}
        <Stat
          label={calculation.ovenCost !== null ? "Cost per cookie, with oven" : "Cost per cookie"}
          value={formatLKR(calculation.costPerCookie)}
        />
      </dl>
      {!calculation.complete && (
        <p className="mb-6 flex items-start gap-2 rounded-lg bg-warning-bg px-4 py-3 font-semibold text-warning">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          Some ingredients had no price when this was saved, so the costs leave them out.
        </p>
      )}
      <ScaledLinesTable
        rows={calculation.lines.map((line) => ({
          ingredientId: line.ingredientId,
          name: line.name,
          baseUnit: line.unit,
          displayQty: line.displayQty,
          costQty: line.costQty,
          unitCost: line.unitCost,
          lineCost: line.lineCost,
        }))}
      />
    </>
  );
}
