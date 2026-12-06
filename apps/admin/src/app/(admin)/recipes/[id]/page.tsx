import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleCheck, NotebookPen, Pencil } from "lucide-react";
import { ArchivedBadge } from "@/components/data/ArchivedBadge";
import { Stat } from "@/components/data/Stat";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { ArchiveCookieTypeButton } from "@/features/recipes/components/ArchiveCookieTypeButton";
import { CostSourceBadge } from "@/components/data/CostSourceBadge";
import { CookieTypeImage } from "@/features/recipes/components/CookieTypeImage";
import { VersionHistory } from "@/features/recipes/components/VersionHistory";
import { getCookieType, getRecipeVersion } from "@/features/recipes/queries";
import { recipeIdSchema } from "@/features/recipes/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { formatLKR } from "@haru/domain/money";
import { formatQty } from "@/lib/units";

export const metadata: Metadata = { title: "Cookie type" };

export default async function CookieTypePage({ params, searchParams }: PageProps<"/recipes/[id]">) {
  await requireAdmin();
  const id = recipeIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const cookieType = await getCookieType(id.data);
  if (!cookieType) notFound();
  const current = cookieType.currentVersionId
    ? await getRecipeVersion(cookieType.currentVersionId)
    : null;
  const { saved } = await searchParams;
  const savedVersion =
    typeof saved === "string" && current && saved === String(current.versionNumber) ? saved : null;

  return (
    <>
      <BackLink href="/recipes">Recipes</BackLink>
      <PageHeader
        title={cookieType.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            {current ? `Recipe version ${current.versionNumber}` : "No recipe yet"}
            {cookieType.archived && <ArchivedBadge />}
          </span>
        }
      />
      {savedVersion && (
        <p
          role="status"
          className="mb-6 flex items-center gap-2 rounded-lg bg-success-bg px-4 py-3 font-semibold text-success"
        >
          <CircleCheck aria-hidden="true" className="size-5 shrink-0" />
          Recipe saved as version {savedVersion}.
        </p>
      )}
      {cookieType.image && (
        <CookieTypeImage
          recipeId={cookieType.id}
          image={cookieType.image}
          sizes="(min-width: 640px) 24rem, 100vw"
          className="mb-6 w-full max-w-96"
        />
      )}
      {cookieType.description && (
        <p className="mb-6 max-w-prose wrap-anywhere whitespace-pre-line">
          {cookieType.description}
        </p>
      )}
      {current && (
        <section aria-labelledby="cost-heading" className="mb-8">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 id="cost-heading" className="text-xl">
              Estimated cost
            </h2>
            <CostSourceBadge source={current.cost.source} />
          </div>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Cost per cookie" value={formatLKR(current.cost.costPerCookie)} />
            <Stat label="Recipe cost" value={formatLKR(current.cost.recipeCost)} />
            <Stat
              label={current.usesMeasuredDough ? "Dough (measured)" : "Dough (estimated)"}
              value={formatQty(current.baseDoughG, "G")}
            />
            <Stat
              label="Cookie weight"
              value={`${formatQty(current.standardCookieWeightG, "G")} · ${current.expectedYield} cookies`}
            />
          </dl>
          {!current.cost.complete && (
            <p className="mt-3 rounded-lg bg-warning-bg px-4 py-3 font-semibold text-warning">
              Some ingredients have no price yet, so these costs leave them out.
            </p>
          )}
        </section>
      )}
      <div className="flex flex-wrap items-start gap-2">
        {current && !cookieType.archived && (
          <Button asChild size="sm">
            <Link href={`/recipes/${cookieType.id}/versions/new`}>
              <NotebookPen aria-hidden="true" />
              Edit recipe
            </Link>
          </Button>
        )}
        <Button asChild variant="outline" size="sm">
          <Link href={`/recipes/${cookieType.id}/edit`}>
            <Pencil aria-hidden="true" />
            Edit details
          </Link>
        </Button>
        <ArchiveCookieTypeButton
          recipeId={cookieType.id}
          name={cookieType.name}
          archived={cookieType.archived}
        />
      </div>
      {cookieType.versions.length > 0 && <VersionHistory cookieType={cookieType} />}
    </>
  );
}
