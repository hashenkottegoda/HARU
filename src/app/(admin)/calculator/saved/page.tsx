import type { Metadata } from "next";
import Link from "next/link";
import { Calculator, Search } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { SavedCalculationList } from "@/features/calculator/components/SavedCalculationList";
import { listCalculations } from "@/features/calculator/queries";
import { calculationFiltersSchema } from "@/features/calculator/schemas";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Saved calculations" };

export default async function SavedCalculationsPage({
  searchParams,
}: PageProps<"/calculator/saved">) {
  await requireAdmin();
  const filters = calculationFiltersSchema.parse(await searchParams);
  const rows = await listCalculations(filters);

  return (
    <>
      <BackLink href="/calculator">Calculator</BackLink>
      <PageHeader
        title="Saved calculations"
        description="Each one keeps the costs it was saved with, even when prices change."
      />
      <form
        role="search"
        aria-label="Filter saved calculations"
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
            <Link href="/calculator/saved">Clear</Link>
          </Button>
        )}
      </form>
      <SavedCalculationList
        rows={rows}
        empty={
          <EmptyState
            title="No saved calculations"
            description="Scale a recipe in the calculator, then save it to keep its numbers."
            action={
              <Button asChild>
                <Link href="/calculator">
                  <Calculator aria-hidden="true" />
                  Open the calculator
                </Link>
              </Button>
            }
          />
        }
      />
    </>
  );
}
