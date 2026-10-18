import Link from "next/link";
import { ArchivedBadge } from "@/components/data/ArchivedBadge";
import { formatInstant } from "@/lib/dates";
import type { CookieTypeDetail } from "../queries";
import { ArchiveVersionButton } from "./ArchiveVersionButton";

/** Every saved version, newest first. Versions are never edited or deleted, only archived. */
export function VersionHistory({ cookieType }: { cookieType: CookieTypeDetail }) {
  return (
    <section aria-labelledby="versions-heading" className="mt-8">
      <h2 id="versions-heading" className="mb-3 text-xl">
        Version history
      </h2>
      <ol className="flex flex-col gap-3">
        {cookieType.versions.map((version) => {
          const isCurrent = version.id === cookieType.currentVersionId;
          return (
            <li
              key={version.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/recipes/${cookieType.id}/versions/${version.id}`}
                    prefetch={false}
                    className="font-semibold text-primary-strong underline-offset-4 hover:underline"
                  >
                    Version {version.versionNumber}
                  </Link>
                  {isCurrent && <CurrentBadge />}
                  {version.archived && <ArchivedBadge />}
                </div>
                <p className="text-sm wrap-anywhere text-muted-foreground">
                  Saved {formatInstant(version.createdAt)} by {version.createdByName}
                </p>
              </div>
              {!isCurrent && (
                <ArchiveVersionButton
                  versionId={version.id}
                  versionNumber={version.versionNumber}
                  archived={version.archived}
                />
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function CurrentBadge() {
  return (
    <span className="inline-flex items-center rounded-full bg-success-bg px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap text-success">
      Current
    </span>
  );
}
