import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/layout/SectionPlaceholder";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage() {
  await requireAdmin();
  return (
    <SectionPlaceholder
      title="Reports"
      milestone="M10"
      summary="Costs, consumption, production and price history."
    />
  );
}
