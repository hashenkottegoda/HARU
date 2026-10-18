import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArchivedBadge } from "@/components/data/ArchivedBadge";
import { Stat } from "@/components/data/Stat";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { ArchiveVersionButton } from "@/features/recipes/components/ArchiveVersionButton";
import { CostSourceBadge } from "@/features/recipes/components/CostSource";
import { RecipeLines } from "@/features/recipes/components/RecipeLines";
import { CurrentBadge } from "@/features/recipes/components/VersionHistory";
import { getRecipeVersion } from "@/features/recipes/queries";
import { recipeIdSchema } from "@/features/recipes/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { formatInstant } from "@/lib/dates";
import { formatLKR } from "@/lib/money";
import { formatQty, formatUnitCost } from "@/lib/units";

export const metadata: Metadata = { title: "Recipe version" };

/** A saved recipe version, read-only: versions are never edited (D-37). */
export default async function RecipeVersionPage({
  params,
}: PageProps<"/recipes/[id]/versions/[versionId]">) {
  await requireAdmin();
  const { id, versionId } = await params;
  const recipeId = recipeIdSchema.safeParse(id);
  const parsedVersionId = recipeIdSchema.safeParse(versionId);
  if (!recipeId.success || !parsedVersionId.success) notFound();
  const version = await getRecipeVersion(parsedVersionId.data);
  if (!version || version.recipeId !== recipeId.data) notFound();

  return (
    <>
      <BackLink href={`/recipes/${version.recipeId}`}>{version.recipeName}</BackLink>
      <PageHeader
        title={`${version.recipeName}: version ${version.versionNumber}`}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            Saved {formatInstant(version.createdAt)} by {version.createdByName}
            {version.isCurrent && <CurrentBadge />}
            {version.archived && <ArchivedBadge />}
          </span>
        }
        actions={
          !version.isCurrent && (
            <ArchiveVersionButton
              versionId={version.id}
              versionNumber={version.versionNumber}
              archived={version.archived}
            />
          )
        }
      />
      <section aria-labelledby="dough-heading" className="mb-8">
        <h2 id="dough-heading" className="mb-3 text-xl">
          Dough and yield
        </h2>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Estimated dough" value={formatQty(version.estimatedDoughG, "G")} />
          <Stat
            label={
              version.usesMeasuredDough ? "Base dough (measured)" : "Base dough (using estimate)"
            }
            value={formatQty(version.baseDoughG, "G")}
          />
          <Stat label="Cookie weight" value={formatQty(version.standardCookieWeightG, "G")} />
          <Stat
            label="Expected yield"
            value={`${version.expectedYield} cookies (suggested ${version.suggestedYield})`}
          />
        </dl>
      </section>
      <section aria-labelledby="lines-heading" className="mb-8">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 id="lines-heading" className="text-xl">
            Ingredients and cost
          </h2>
          <CostSourceBadge source={version.cost.source} />
        </div>
        <p className="mb-3 text-muted-foreground">
          Costs use today&apos;s ingredient prices, not the prices when this version was saved.
        </p>
        <RecipeLines lines={version.lines} />
        <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat label="Recipe cost" value={formatLKR(version.cost.recipeCost)} />
          <Stat
            label="Cost per gram"
            value={`${formatLKR(version.cost.costPerGram)} (${formatUnitCost(version.cost.costPerGram, "G")})`}
          />
          <Stat label="Cost per cookie" value={formatLKR(version.cost.costPerCookie)} />
        </dl>
        {!version.cost.complete && (
          <p className="mt-3 rounded-lg bg-warning-bg px-4 py-3 font-semibold text-warning">
            Some ingredients have no price yet, so these costs leave them out.
          </p>
        )}
      </section>
      {version.notes && (
        <section aria-labelledby="notes-heading">
          <h2 id="notes-heading" className="mb-2 text-xl">
            Notes
          </h2>
          <p className="max-w-prose wrap-anywhere whitespace-pre-line">{version.notes}</p>
        </section>
      )}
    </>
  );
}
