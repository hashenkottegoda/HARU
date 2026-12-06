import type { Metadata } from "next";
import Link from "next/link";
import { PackagePlus, Plus, Search } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { IngredientList } from "@/features/inventory/components/IngredientList";
import { listIngredients } from "@/features/inventory/queries";
import { CATEGORIES, CATEGORY_LABEL, ingredientFiltersSchema } from "@/features/inventory/schemas";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Inventory" };

export default async function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  await requireAdmin();
  const filters = ingredientFiltersSchema.parse(await searchParams);
  const rows = await listIngredients(filters);
  const filtered = Boolean(filters.q || filters.category || filters.archived);
  const lowCount = rows.filter((row) => row.isLow && !row.archived).length;

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Ingredients, pack sizes, purchases and stock levels."
        actions={
          <>
            <Button asChild>
              <Link href="/inventory/purchases/new">
                <PackagePlus aria-hidden="true" />
                Record purchase
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/inventory/new">
                <Plus aria-hidden="true" />
                Add ingredient
              </Link>
            </Button>
          </>
        }
      />
      <form
        role="search"
        aria-label="Filter ingredients"
        className="mb-6 grid gap-4 rounded-xl border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_14rem] lg:grid-cols-[minmax(0,1fr)_14rem_auto_auto] lg:items-end"
      >
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="q">Search by name</Label>
          <Input id="q" name="q" type="search" defaultValue={filters.q ?? ""} autoComplete="off" />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="category">Category</Label>
          <NativeSelect id="category" name="category" defaultValue={filters.category ?? ""}>
            <option value="">All categories</option>
            {CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {CATEGORY_LABEL[category]}
              </option>
            ))}
          </NativeSelect>
        </div>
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
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="secondary">
            <Search aria-hidden="true" />
            Filter
          </Button>
          {filtered && (
            <Button asChild variant="ghost">
              <Link href="/inventory">Clear</Link>
            </Button>
          )}
        </div>
      </form>
      {lowCount > 0 && (
        <p
          role="status"
          className="mb-4 rounded-lg bg-warning-bg px-4 py-3 font-semibold text-warning"
        >
          {lowCount === 1 ? "1 ingredient is" : `${lowCount} ingredients are`} at or below the
          low-stock threshold.
        </p>
      )}
      <IngredientList
        rows={rows}
        empty={
          <EmptyState
            title={filtered ? "No ingredients match" : "No ingredients yet"}
            description={
              filtered
                ? "Try another name or category, or clear the filters."
                : "Add the ingredients you bake with, then record purchases to track stock and cost."
            }
            action={
              filtered ? undefined : (
                <Button asChild>
                  <Link href="/inventory/new">
                    <Plus aria-hidden="true" />
                    Add ingredient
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
