import type { Metadata } from "next";
import Link from "next/link";
import { History, Plus } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Calculator } from "@/features/calculator/components/Calculator";
import { getCalculatorData } from "@/features/calculator/queries";
import { calculatorParamsSchema } from "@/features/calculator/schemas";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Calculator" };

export default async function CalculatorPage({ searchParams }: PageProps<"/calculator">) {
  await requireAdmin();
  const params = calculatorParamsSchema.parse(await searchParams);
  const data = await getCalculatorData(params);

  return (
    <>
      <PageHeader
        title="Calculator"
        description="Scale a recipe to any number and size of cookies. It never changes stock."
        actions={
          <Button asChild variant="outline">
            <Link href="/calculator/saved">
              <History aria-hidden="true" />
              Saved calculations
            </Link>
          </Button>
        }
      />
      {data.cookieTypes.length === 0 ? (
        <EmptyState
          title="No cookie types yet"
          description="Create a cookie type with its recipe first, then scale it here."
          action={
            <Button asChild>
              <Link href="/recipes/new">
                <Plus aria-hidden="true" />
                New cookie type
              </Link>
            </Button>
          }
        />
      ) : (
        <Calculator
          {...data}
          // Only when the URL names this recipe: a new choice starts from its own defaults.
          initialCookies={data.recipe && params.version ? params.cookies : undefined}
          initialWeight={data.recipe && params.version ? params.weight : undefined}
          initialOven={data.recipe && params.version ? params.oven : undefined}
        />
      )}
    </>
  );
}
