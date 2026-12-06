import type { Metadata } from "next";
import Link from "next/link";
import { Filter, Plus } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { SessionList } from "@/features/baking/components/SessionList";
import { listSessions } from "@/features/baking/queries";
import { SESSION_STATUSES, STATUS_LABEL, sessionFiltersSchema } from "@/features/baking/schemas";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Baking" };

export default async function BakingPage({ searchParams }: PageProps<"/baking">) {
  await requireAdmin();
  const filters = sessionFiltersSchema.parse(await searchParams);
  const rows = await listSessions(filters);
  const filtered = Boolean(filters.status || filters.from || filters.to);

  return (
    <>
      <PageHeader
        title="Baking"
        description="Baking sessions, oven time and production costs. Drafts never use stock."
        actions={
          <Button asChild>
            <Link href="/baking/new">
              <Plus aria-hidden="true" />
              New session
            </Link>
          </Button>
        }
      />
      <form
        role="search"
        aria-label="Filter baking sessions"
        className="mb-6 grid gap-4 rounded-xl border bg-card p-4 sm:grid-cols-3 lg:grid-cols-[repeat(3,minmax(0,12rem))_auto] lg:items-end"
      >
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="sessions-status">Status</Label>
          <NativeSelect id="sessions-status" name="status" defaultValue={filters.status ?? ""}>
            <option value="">All statuses</option>
            {SESSION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABEL[status]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="sessions-from">Baked from</Label>
          <Input id="sessions-from" name="from" type="date" defaultValue={filters.from ?? ""} />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="sessions-to">Baked to</Label>
          <Input id="sessions-to" name="to" type="date" defaultValue={filters.to ?? ""} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="secondary">
            <Filter aria-hidden="true" />
            Filter
          </Button>
          {filtered && (
            <Button asChild variant="ghost">
              <Link href="/baking">Clear</Link>
            </Button>
          )}
        </div>
      </form>
      <SessionList
        rows={rows}
        empty={
          <EmptyState
            title={filtered ? "No sessions match these filters" : "No baking sessions yet"}
            description={
              filtered
                ? "Try another status or date range."
                : "Each session records what you baked on a day, its oven time and its costs."
            }
          />
        }
      />
    </>
  );
}
