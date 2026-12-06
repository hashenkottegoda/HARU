import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, Calculator, CookingPot, PackagePlus, Plus, TriangleAlert } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { Stat } from "@/components/data/Stat";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { formatOvenTime } from "@/features/baking/components/format";
import { SessionStatusBadge } from "@/features/baking/components/SessionStatusBadge";
import { listSessions } from "@/features/baking/queries";
import { inventorySummary, productionTotals } from "@/features/reports/queries";
import { listCookieTypes } from "@/features/recipes/queries";
import { requireAdmin } from "@/lib/auth/guard";
import { businessDay, formatDay } from "@/lib/dates";
import { formatLKR } from "@haru/domain/money";
import { formatQty } from "@/lib/units";

export const metadata: Metadata = { title: "Dashboard" };

const RECENT_SESSIONS = 5;

// Links in the cards are whole-row targets of at least 44 px (ARCH §7.5).
const linkClass =
  "inline-flex min-h-11 items-center font-semibold text-primary-strong underline-offset-4 hover:underline";

/** The at-a-glance home screen (plan §3). Every figure comes from the reports and feature reads. */
export default async function DashboardPage() {
  await requireAdmin();
  const today = businessDay(new Date());
  const monthStart = `${today.slice(0, 8)}01`;
  // The whole calendar month: a session can be dated later this month than today.
  const [year = 0, monthNumber = 0] = today.split("-").map(Number);
  const monthEnd = new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
  const [inventory, month, allTime, recent, cookieTypes] = await Promise.all([
    inventorySummary(),
    productionTotals({ from: monthStart, to: monthEnd }),
    productionTotals(),
    listSessions({}, { take: RECENT_SESSIONS }),
    listCookieTypes(),
  ]);

  const quickActions = (
    <section aria-labelledby="quick-actions" className="mb-6">
      <h2 id="quick-actions" className="sr-only">
        Quick actions
      </h2>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link href="/inventory/purchases/new">
            <PackagePlus aria-hidden="true" />
            Add stock
          </Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/calculator">
            <Calculator aria-hidden="true" />
            Calculate a recipe
          </Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/baking/new">
            <CookingPot aria-hidden="true" />
            Record a baking session
          </Link>
        </Button>
      </div>
    </section>
  );

  if (inventory.ingredientCount === 0 && cookieTypes.length === 0 && recent.length === 0) {
    return (
      <>
        <PageHeader title="Dashboard" />
        <EmptyState
          title="Welcome to HARU Admin"
          description="Start by adding your ingredients and the stock you have, then create your cookie types and their recipes."
          action={
            <Button asChild>
              <Link href="/inventory/new">
                <Plus aria-hidden="true" />
                Add an ingredient
              </Link>
            </Button>
          }
        />
      </>
    );
  }

  return (
    <>
      <PageHeader title="Dashboard" description="Stock, production and costs at a glance." />
      {quickActions}

      <section aria-label="Summary" className="mb-8">
        <dl className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          <Stat label="Ingredients" value={String(inventory.ingredientCount)} />
          <Stat label="Low on stock" value={String(inventory.lowStock.length)} />
          <Stat label="Stock value" value={formatLKR(inventory.stockValue)} />
          <Stat label="Sessions this month" value={String(month.sessions)} />
          <Stat label="Cookies this month" value={String(month.cookies)} />
          <Stat label="Sessions, all time" value={String(allTime.sessions)} />
          <Stat label="Cookies, all time" value={String(allTime.cookies)} />
        </dl>
        <p className="mt-2 text-sm text-muted-foreground">
          Sessions and cookies count confirmed baking only. Stock value is stock × average cost.
        </p>
      </section>

      <div className="mb-8 grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="low-stock" className="min-w-0 rounded-xl border bg-card p-4">
          <h2 id="low-stock" className="mb-3 text-xl">
            Low stock
          </h2>
          {inventory.lowStock.length === 0 ? (
            <p className="text-muted-foreground">Every ingredient is above its low-stock level.</p>
          ) : (
            <ul className="flex flex-col divide-y">
              {inventory.lowStock.map((row) => (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1"
                >
                  <span className="inline-flex min-w-0 items-center gap-2">
                    <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning" />
                    <Link href={`/inventory/${row.id}`} className={`${linkClass} wrap-anywhere`}>
                      {row.name}
                    </Link>
                  </span>
                  <span className="tabular-nums">
                    {formatQty(row.stockQty, row.baseUnit, { summary: true })}
                    <span className="text-muted-foreground">
                      {" "}
                      of {formatQty(row.lowStockThreshold, row.baseUnit, { summary: true })}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          aria-labelledby="cost-per-cookie"
          className="min-w-0 rounded-xl border bg-card p-4"
        >
          <h2 id="cost-per-cookie" className="mb-1 text-xl">
            Estimated cost per cookie
          </h2>
          <p className="mb-3 text-sm text-muted-foreground">
            Each cookie type&apos;s current recipe at its standard weight, at today&apos;s prices.
          </p>
          {cookieTypes.length === 0 ? (
            <p className="text-muted-foreground">
              No cookie types yet.{" "}
              <Link href="/recipes/new" className={linkClass}>
                Create one
              </Link>
            </p>
          ) : (
            <ul className="flex flex-col divide-y">
              {cookieTypes.map((type) => (
                <li
                  key={type.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1"
                >
                  <span className="inline-flex min-w-0 items-center gap-2">
                    <BookOpen
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                    <Link href={`/recipes/${type.id}`} className={`${linkClass} wrap-anywhere`}>
                      {type.name}
                    </Link>
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    {type.currentVersion ? formatLKR(type.currentVersion.cost.costPerCookie) : "—"}
                    {type.currentVersion && !type.currentVersion.cost.complete && (
                      <>
                        <TriangleAlert
                          aria-hidden="true"
                          className="size-4 shrink-0 text-warning"
                        />
                        <span className="sr-only">(some ingredients have no price)</span>
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section aria-labelledby="recent-sessions">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="recent-sessions" className="text-xl">
            Recent baking sessions
          </h2>
          <Link href="/baking" className={linkClass}>
            All sessions
          </Link>
        </div>
        {recent.length === 0 ? (
          <p className="rounded-xl border bg-card p-4 text-muted-foreground">
            No baking sessions yet.
          </p>
        ) : (
          <ul className="flex flex-col divide-y rounded-xl border bg-card px-4">
            {recent.map((session) => (
              <li
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <Link href={`/baking/${session.id}`} prefetch={false} className={linkClass}>
                      Baking on {formatDay(session.bakedOn)}
                    </Link>
                    <SessionStatusBadge status={session.status} />
                  </span>
                  <span className="text-sm wrap-anywhere text-muted-foreground">
                    {session.cookieTypes.join(", ")} · {session.cookiesProduced} cookies ·{" "}
                    {formatOvenTime(session.ovenMinutes)} in the oven
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  {session.costPerCookie === null ? "—" : formatLKR(session.costPerCookie)}
                  <span className="text-sm text-muted-foreground">
                    per cookie{session.costIsEstimate ? " (est.)" : ""}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
