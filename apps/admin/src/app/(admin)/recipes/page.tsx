import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { CookieTypeList } from "@/features/recipes/components/CookieTypeList";
import { listCookieTypes } from "@/features/recipes/queries";
import { cookieTypeFiltersSchema } from "@/features/recipes/schemas";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Recipes" };

export default async function RecipesPage({ searchParams }: PageProps<"/recipes">) {
  await requireAdmin();
  const filters = cookieTypeFiltersSchema.parse(await searchParams);
  const rows = await listCookieTypes(filters);

  return (
    <>
      <PageHeader
        title="Recipes"
        description="Cookie types and their versioned recipes. Costs use today's ingredient prices."
        actions={
          <Button asChild>
            <Link href="/recipes/new">
              <Plus aria-hidden="true" />
              New cookie type
            </Link>
          </Button>
        }
      />
      <form
        role="search"
        aria-label="Filter cookie types"
        className="mb-6 flex flex-wrap items-center gap-4 rounded-xl border bg-card p-4"
      >
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            name="archived"
            value="1"
            defaultChecked={filters.archived}
            className="size-5 accent-primary"
          />
          Show archived
        </label>
        <Button type="submit" variant="secondary">
          <Search aria-hidden="true" />
          Filter
        </Button>
        {filters.archived && (
          <Button asChild variant="ghost">
            <Link href="/recipes">Clear</Link>
          </Button>
        )}
      </form>
      <CookieTypeList
        rows={rows}
        empty={
          <EmptyState
            title={filters.archived ? "No cookie types" : "No cookie types yet"}
            description="Each cookie type has a standard recipe. Every change saves a new version, so past bakes keep the recipe they used."
            action={
              filters.archived ? undefined : (
                <Button asChild>
                  <Link href="/recipes/new">
                    <Plus aria-hidden="true" />
                    New cookie type
                  </Link>
                </Button>
              )
            }
          />
        }
      />
    </>
  );
}
