import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ResponsiveTable, type Column } from "@/components/data/ResponsiveTable";
import { Stat } from "@/components/data/Stat";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { CancelDraftButton } from "@/features/baking/components/CancelDraftButton";
import { formatOvenTime } from "@/features/baking/components/format";
import { sessionLabel } from "@/features/baking/components/SessionList";
import { SessionStatusBadge } from "@/features/baking/components/SessionStatusBadge";
import { getSession, type SessionItemDetail } from "@/features/baking/queries";
import { sessionIdSchema } from "@/features/baking/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { formatInstant } from "@/lib/dates";
import { formatLKR } from "@/lib/money";
import { formatQty } from "@/lib/units";

export const metadata: Metadata = { title: "Baking session" };

const lkr = (value: string | null) => (value === null ? "—" : formatLKR(value));

const columns: Column<SessionItemDetail>[] = [
  {
    key: "type",
    header: "Cookie type",
    cell: (item) => (
      <Link
        href={`/recipes/${item.recipeId}/versions/${item.recipeVersionId}`}
        prefetch={false}
        className="font-semibold wrap-anywhere text-primary-strong underline-offset-4 hover:underline"
      >
        {item.recipeName} · v{item.versionNumber}
      </Link>
    ),
  },
  {
    key: "weight",
    header: "Weight per cookie",
    numeric: true,
    cell: (item) => formatQty(item.cookieWeightG, "G"),
  },
  { key: "produced", header: "Produced", numeric: true, cell: (item) => item.cookiesProduced },
  { key: "waste", header: "Waste", numeric: true, cell: (item) => item.wasteCount },
  { key: "saleable", header: "Saleable", numeric: true, cell: (item) => item.saleableCount },
  { key: "dough", header: "Raw dough", numeric: true, cell: (item) => formatQty(item.doughG, "G") },
  {
    key: "ingredients",
    header: "Ingredients",
    numeric: true,
    cell: (item) => (
      <span className="inline-flex items-center justify-end gap-1">
        {formatLKR(item.ingredientCost)}
        {!item.complete && (
          <>
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning" />
            <span className="sr-only">(some ingredients have no price)</span>
          </>
        )}
      </span>
    ),
  },
  { key: "oven", header: "Oven share", numeric: true, cell: (item) => formatLKR(item.ovenCost) },
  { key: "total", header: "Total", numeric: true, cell: (item) => formatLKR(item.totalCost) },
  {
    key: "perCookie",
    header: "Per cookie",
    numeric: true,
    cell: (item) => formatLKR(item.costPerCookie),
  },
  {
    key: "perSaleable",
    header: "Per saleable cookie",
    numeric: true,
    cell: (item) => lkr(item.costPerSaleable),
  },
];

/** A baking session, read-only. Draft costs are the estimate from its last save (§4.10). */
export default async function BakingSessionPage({ params }: PageProps<"/baking/[id]">) {
  await requireAdmin();
  const id = sessionIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const session = await getSession(id.data);
  if (!session) notFound();
  const { totals } = session;

  return (
    <>
      <BackLink href="/baking">Baking</BackLink>
      <PageHeader
        title={sessionLabel(session)}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <SessionStatusBadge status={session.status} />
            Recorded {formatInstant(session.createdAt)} by {session.createdByName}
            {session.cancelledAt &&
              ` · cancelled ${formatInstant(session.cancelledAt)} by ${session.cancelledByName}`}
          </span>
        }
        actions={
          session.status === "DRAFT" && (
            <>
              <Button asChild>
                <Link href={`/baking/${session.id}/edit`}>
                  <Pencil aria-hidden="true" />
                  Edit draft
                </Link>
              </Button>
              <CancelDraftButton sessionId={session.id} lockVersion={session.lockVersion} />
            </>
          )
        }
      />
      <p className="mb-6 text-muted-foreground">
        {session.status === "DRAFT"
          ? "A draft: these are estimated costs at the prices when it was last saved. It uses no stock until it is confirmed."
          : session.status === "CANCELLED"
            ? "Cancelled: kept for the record. It used no stock."
            : "Estimated costs at the prices when the draft was last saved."}
      </p>
      <dl className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Oven time" value={formatOvenTime(session.ovenMinutes)} />
        <Stat label="Oven rate (per hour)" value={formatLKR(session.ovenRateSnapshot)} />
        {session.ovenTemperatureC !== null && (
          <Stat label="Temperature" value={`${session.ovenTemperatureC} °C`} />
        )}
        {session.preheatMinutes !== null && (
          <Stat label="Preheating" value={formatOvenTime(session.preheatMinutes)} />
        )}
        <Stat label="Cookies produced" value={String(totals.cookiesProduced)} />
        <Stat label="Saleable" value={String(totals.saleableCount)} />
        <Stat label="Raw dough" value={formatQty(totals.doughG, "G")} />
        <Stat label="Ingredient cost (est.)" value={formatLKR(totals.ingredientCost)} />
        <Stat label="Oven cost" value={formatLKR(totals.ovenCost)} />
        <Stat label="Total cost (est.)" value={formatLKR(totals.totalCost)} />
        <Stat label="Cost per cookie (est.)" value={lkr(totals.costPerCookie)} />
        <Stat label="Cost per saleable cookie (est.)" value={lkr(totals.costPerSaleable)} />
      </dl>
      {!totals.complete && (
        <p className="mb-6 flex items-start gap-2 rounded-lg bg-warning-bg px-4 py-3 font-semibold text-warning">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          Some ingredients had no price when this was saved, so the costs leave them out.
        </p>
      )}
      <h2 className="mb-3 text-2xl">Cookie types</h2>
      <ResponsiveTable
        caption="Cookie types in this session"
        columns={columns}
        rows={session.items}
        getRowKey={(item) => item.id}
      />
      {session.notes && (
        <section aria-labelledby="session-notes" className="mt-6">
          <h2 id="session-notes" className="mb-2 text-2xl">
            Notes
          </h2>
          <p className="wrap-anywhere whitespace-pre-line">{session.notes}</p>
        </section>
      )}
    </>
  );
}
