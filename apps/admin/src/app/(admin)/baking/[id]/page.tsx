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
import { ConfirmSessionPanel } from "@/features/baking/components/ConfirmSessionPanel";
import { DuplicateSessionButton } from "@/features/baking/components/DuplicateSessionButton";
import { ReverseSessionPanel } from "@/features/baking/components/ReverseSessionPanel";
import { formatOvenTime } from "@/features/baking/components/format";
import { sessionLabel } from "@/features/baking/components/SessionList";
import { SessionStatusBadge } from "@/features/baking/components/SessionStatusBadge";
import {
  getConfirmPreview,
  getSession,
  type ConsumptionRow,
  type SessionItemDetail,
} from "@/features/baking/queries";
import { sessionIdSchema } from "@/features/baking/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { formatInstant } from "@/lib/dates";
import { Decimal } from "@haru/domain/decimal";
import { formatLKR } from "@haru/domain/money";
import { formatQty, formatUnitCost } from "@/lib/units";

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

/** Estimated (last draft save) vs actual (confirmation), with the difference (§4.10). */
const actualColumns: Column<SessionItemDetail>[] = [
  ...columns.slice(0, 6),
  {
    key: "estimate",
    header: "Estimated total",
    numeric: true,
    cell: (item) => formatLKR(item.totalCost),
  },
  {
    key: "actualIngredients",
    header: "Actual ingredients",
    numeric: true,
    cell: (item) => lkr(item.actual?.ingredientCost ?? null),
  },
  {
    key: "oven",
    header: "Oven share",
    numeric: true,
    cell: (item) => lkr(item.actual?.ovenCost ?? null),
  },
  {
    key: "actual",
    header: "Actual total",
    numeric: true,
    cell: (item) => lkr(item.actual?.totalCost ?? null),
  },
  {
    key: "difference",
    header: "Difference",
    numeric: true,
    cell: (item) => {
      if (!item.actual) return "—";
      const diff = new Decimal(item.actual.totalCost).minus(item.totalCost);
      return `${diff.isNegative() ? "−" : "+"}${formatLKR(diff.abs())}`;
    },
  },
  {
    key: "perCookie",
    header: "Per cookie",
    numeric: true,
    cell: (item) => lkr(item.actual?.costPerCookie ?? null),
  },
  {
    key: "perSaleable",
    header: "Per saleable cookie",
    numeric: true,
    cell: (item) => lkr(item.actual?.costPerSaleable ?? null),
  },
];

const consumptionColumns: Column<ConsumptionRow>[] = [
  {
    key: "ingredient",
    header: "Ingredient",
    cell: (row) => (
      <Link
        href={`/inventory/${row.ingredientId}#ledger`}
        prefetch={false}
        aria-label={`${row.ingredientName}: stock ledger`}
        className="font-semibold wrap-anywhere text-primary-strong underline-offset-4 hover:underline"
      >
        {row.ingredientName}
      </Link>
    ),
  },
  {
    key: "type",
    header: "Cookie type",
    cell: (row) => <span className="wrap-anywhere">{row.itemLabel}</span>,
  },
  {
    key: "scaled",
    header: "Recipe amount",
    numeric: true,
    cell: (row) => formatQty(row.scaledQty, row.baseUnit),
  },
  {
    key: "deducted",
    header: "Deducted",
    numeric: true,
    cell: (row) => formatQty(row.deductedQty, row.baseUnit),
  },
  {
    key: "unitCost",
    header: "Unit cost",
    numeric: true,
    cell: (row) => formatUnitCost(row.unitCost, row.baseUnit),
  },
  { key: "cost", header: "Cost", numeric: true, cell: (row) => formatLKR(row.cost) },
];

/** A baking session, read-only. Draft costs are the estimate from its last save (§4.10). */
export default async function BakingSessionPage({ params }: PageProps<"/baking/[id]">) {
  await requireAdmin();
  const id = sessionIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const session = await getSession(id.data);
  if (!session) notFound();
  const { totals, actual } = session;
  const preview = session.status === "DRAFT" ? await getConfirmPreview(session) : null;

  return (
    <>
      <BackLink href="/baking">Baking</BackLink>
      <PageHeader
        title={sessionLabel(session)}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <SessionStatusBadge status={session.status} />
            Recorded {formatInstant(session.createdAt)} by {session.createdByName}
            {session.confirmedAt &&
              ` · confirmed ${formatInstant(session.confirmedAt)} by ${session.confirmedByName}`}
            {session.reversedAt &&
              ` · reversed ${formatInstant(session.reversedAt)} by ${session.reversedByName}`}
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
            : session.status === "CONFIRMED"
              ? "Confirmed: its ingredients were deducted from stock and these are the actual costs. It can't be edited; reverse it to correct a mistake."
              : "Reversed: its stock was returned. The costs are kept for the record and left out of report totals."}
      </p>
      {session.correctsSessionId && (
        <p className="mb-6">
          This session re-records{" "}
          <Link
            href={`/baking/${session.correctsSessionId}`}
            className="font-semibold text-primary-strong underline underline-offset-4"
          >
            a reversed session
          </Link>
          .
        </p>
      )}
      {session.status === "REVERSED" && (
        <div className="mb-6 flex flex-col gap-3 rounded-xl border bg-card p-4">
          <p className="wrap-anywhere">
            <span className="font-semibold">Reason:</span> {session.reversalReason}
          </p>
          {session.correctedBySessionId ? (
            <p>
              Re-recorded as{" "}
              <Link
                href={`/baking/${session.correctedBySessionId}`}
                className="font-semibold text-primary-strong underline underline-offset-4"
              >
                a new session
              </Link>
              .
            </p>
          ) : (
            <div>
              <DuplicateSessionButton sessionId={session.id} />
            </div>
          )}
        </div>
      )}
      {preview && (
        <div className="mb-6">
          <ConfirmSessionPanel
            sessionId={session.id}
            lockVersion={session.lockVersion}
            preview={preview}
          />
        </div>
      )}
      {session.status === "CONFIRMED" && (
        <div className="mb-6">
          <ReverseSessionPanel sessionId={session.id} />
        </div>
      )}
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
        {actual ? (
          <>
            <Stat label="Ingredient cost" value={formatLKR(actual.ingredientCost)} />
            <Stat label="Oven cost" value={formatLKR(actual.ovenCost)} />
            <Stat label="Total cost" value={formatLKR(actual.totalCost)} />
            <Stat label="Cost per cookie" value={formatLKR(actual.costPerCookie)} />
            <Stat label="Cost per saleable cookie" value={lkr(actual.costPerSaleable)} />
            <Stat label="Estimated total cost" value={formatLKR(totals.totalCost)} />
          </>
        ) : (
          <>
            <Stat label="Ingredient cost (est.)" value={formatLKR(totals.ingredientCost)} />
            <Stat label="Oven cost" value={formatLKR(totals.ovenCost)} />
            <Stat label="Total cost (est.)" value={formatLKR(totals.totalCost)} />
            <Stat label="Cost per cookie (est.)" value={lkr(totals.costPerCookie)} />
            <Stat label="Cost per saleable cookie (est.)" value={lkr(totals.costPerSaleable)} />
          </>
        )}
      </dl>
      {!actual && !totals.complete && (
        <p className="mb-6 flex items-start gap-2 rounded-lg bg-warning-bg px-4 py-3 font-semibold text-warning">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          Some ingredients had no price when this was saved, so the costs leave them out.
        </p>
      )}
      <h2 className="mb-3 text-2xl">Cookie types</h2>
      <ResponsiveTable
        caption="Cookie types in this session"
        columns={actual ? actualColumns : columns}
        rows={session.items}
        getRowKey={(item) => item.id}
      />
      {session.consumption.length > 0 && (
        <section aria-labelledby="consumption-heading" className="mt-6">
          <h2 id="consumption-heading" className="mb-3 text-2xl">
            Stock used
          </h2>
          <ResponsiveTable
            caption="Ingredients deducted at confirmation"
            columns={consumptionColumns}
            rows={session.consumption}
            getRowKey={(row) => row.id}
          />
        </section>
      )}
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
