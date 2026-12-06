import type { ReactNode } from "react";
import Link from "next/link";
import { ArchivedBadge } from "@/components/data/ArchivedBadge";
import { formatLKR } from "@haru/domain/money";
import type { CookieTypeRow } from "../queries";
import { CostSourceBadge } from "@/components/data/CostSourceBadge";
import { CookieTypeImage } from "./CookieTypeImage";

/** The cookie type cards: name, current version, cost per cookie and its source. */
export function CookieTypeList({ rows, empty }: { rows: CookieTypeRow[]; empty: ReactNode }) {
  if (rows.length === 0) return empty;
  return (
    <ul aria-label="Cookie types" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((row) => (
        <li key={row.id} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4">
          {row.image && (
            <CookieTypeImage
              recipeId={row.id}
              image={row.image}
              sizes="(min-width: 1280px) 33vw, (min-width: 640px) 50vw, 100vw"
            />
          )}
          <h2 className="text-xl wrap-anywhere">
            <Link
              href={`/recipes/${row.id}`}
              prefetch={false}
              className="text-primary-strong underline-offset-4 hover:underline"
            >
              {row.name}
            </Link>
          </h2>
          {row.currentVersion ? (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
              <dt className="text-muted-foreground">Recipe</dt>
              <dd className="text-right tabular-nums">
                Version {row.currentVersion.versionNumber}
              </dd>
              <dt className="text-muted-foreground">Cost per cookie</dt>
              <dd className="text-right font-semibold tabular-nums">
                {formatLKR(row.currentVersion.cost.costPerCookie)}
                {!row.currentVersion.cost.complete && (
                  <span className="sr-only"> (incomplete: some ingredients have no price)</span>
                )}
              </dd>
            </dl>
          ) : (
            <p className="text-muted-foreground">No recipe yet.</p>
          )}
          <div className="mt-auto flex flex-wrap gap-2">
            {row.currentVersion && <CostSourceBadge source={row.currentVersion.cost.source} />}
            {row.archived && <ArchivedBadge />}
          </div>
        </li>
      ))}
    </ul>
  );
}
