import type { Metadata } from "next";
import { EmptyState } from "@/components/data/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <>
      <PageHeader title="Dashboard" />
      <EmptyState
        title="Welcome to HARU Admin"
        description="Stock, recipes and baking summaries will appear here as each part of the app is built."
      />
    </>
  );
}
