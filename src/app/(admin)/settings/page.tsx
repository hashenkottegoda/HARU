import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/PageHeader";
import { OvenRateForm } from "@/features/settings/components/OvenRateForm";
import { getOvenRateView } from "@/features/settings/queries";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Settings" };

const changedAt = new Intl.DateTimeFormat("en-LK", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Colombo",
});

export default async function SettingsPage() {
  await requireAdmin();
  const ovenRate = await getOvenRateView();

  return (
    <>
      <PageHeader title="Settings" description="Rates used when costing production." />
      <section aria-labelledby="oven-heading" className="rounded-xl border bg-card p-5 sm:p-6">
        <h2 id="oven-heading" className="mb-1 text-xl">
          Oven
        </h2>
        <p className="mb-5 text-muted-foreground">
          Oven cost = hours × rate, shared across a session’s cookie types by dough weight.
        </p>
        <OvenRateForm initialRate={ovenRate.value} />
        {ovenRate.updatedAt && (
          <p className="mt-5 text-sm wrap-anywhere text-muted-foreground">
            Last changed {changedAt.format(new Date(ovenRate.updatedAt))}
            {ovenRate.updatedByName && <> by {ovenRate.updatedByName}</>}.
          </p>
        )}
      </section>
    </>
  );
}
