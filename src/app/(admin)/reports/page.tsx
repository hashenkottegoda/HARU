import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/layout/SectionPlaceholder";

export const metadata: Metadata = { title: "Reports" };

export default function ReportsPage() {
  return (
    <SectionPlaceholder
      title="Reports"
      milestone="M10"
      summary="Costs, consumption, production and price history."
    />
  );
}
