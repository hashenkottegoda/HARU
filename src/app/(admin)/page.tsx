import type { Metadata } from "next";
import { EmptyState } from "@/components/data/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  await requireAdmin();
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
