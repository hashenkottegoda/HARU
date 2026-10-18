import type { Metadata } from "next";
import Link from "next/link";
import { History, Info, Plus } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { SessionEditor } from "@/features/baking/components/SessionEditor";
import { prefillFromCalculation } from "@/features/baking/components/prefill";
import { getSessionEditorData } from "@/features/baking/queries";
import { calculationLabel } from "@/features/calculator/components/SavedCalculationList";
import { getCalculation } from "@/features/calculator/queries";
import { calculationIdSchema } from "@/features/calculator/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { businessDay } from "@/lib/dates";

export const metadata: Metadata = { title: "New baking session" };

/** A new draft; `?calculation=<id>` starts it from a saved calculation (one item). */
export default async function NewBakingSessionPage({ searchParams }: PageProps<"/baking/new">) {
  await requireAdmin();
  const calculationId = calculationIdSchema.safeParse((await searchParams).calculation);
  const [data, calculation] = await Promise.all([
    getSessionEditorData(),
    calculationId.success ? getCalculation(calculationId.data) : null,
  ]);
  const prefill = calculation && prefillFromCalculation(calculation, data.versions);
  const emptyItem = {
    recipeVersionId: "",
    cookieWeightG: "",
    cookiesProduced: "",
    wasteCount: "0",
  };

  return (
    <>
      <BackLink href="/baking">Baking</BackLink>
      <PageHeader
        title="New baking session"
        description="Record what you baked. It is saved as a draft and uses no stock until it is confirmed."
        actions={
          !calculation && (
            <Button asChild variant="outline">
              <Link href="/calculator/saved">
                <History aria-hidden="true" />
                Start from a saved calculation
              </Link>
            </Button>
          )
        }
      />
      {calculation && (
        <p className="mb-6 flex items-start gap-2 rounded-lg border bg-card px-4 py-3">
          <Info aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary-strong" />
          <span className="wrap-anywhere">
            {prefill === null
              ? `Started from "${calculationLabel(calculation)}", but its cookie type is archived: choose a cookie type.`
              : `Started from "${calculationLabel(calculation)}": its cookie type, cookies and weight${
                  calculation.expectedOvenMinutes === null ? "" : " and oven time"
                } are filled in.${
                  prefill.versionChanged
                    ? " Its recipe version is archived, so the current version is used."
                    : ""
                } Costs use today's prices.`}
          </span>
        </p>
      )}
      {data.versions.length === 0 ? (
        <EmptyState
          title="No cookie types yet"
          description="Create a cookie type with its recipe first, then record its baking here."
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
        <SessionEditor
          // A different starting calculation is a fresh form.
          key={calculation?.id ?? "blank"}
          mode="create"
          {...data}
          defaultValues={{
            bakedOn: businessDay(new Date()),
            ovenHours: prefill?.ovenHours ?? "",
            ovenMinutes: prefill?.ovenMinutes ?? "",
            ovenTemperatureC: "",
            preheatMinutes: "",
            notes: "",
            items: [prefill?.item ?? emptyItem],
          }}
        />
      )}
    </>
  );
}
