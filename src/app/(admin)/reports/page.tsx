import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { REPORTS } from "@/features/reports/components/catalog";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage() {
  await requireAdmin();
  return (
    <>
      <PageHeader
        title="Reports"
        description="Costs, consumption, production and price history. Each report has a date range."
      />
      <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
        {REPORTS.map((report) => (
          <li key={report.slug}>
            <Link
              href={`/reports/${report.slug}`}
              className="flex h-full min-h-11 items-start justify-between gap-3 rounded-xl border bg-card p-4 hover:bg-muted/50"
            >
              <span className="min-w-0">
                <span className="block font-semibold text-primary-strong">{report.title}</span>
                <span className="mt-1 block text-muted-foreground">{report.summary}</span>
              </span>
              <ChevronRight aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
