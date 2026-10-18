import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/layout/SectionPlaceholder";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Baking" };

export default async function BakingPage() {
  await requireAdmin();
  return (
    <SectionPlaceholder
      title="Baking"
      milestone="M7"
      summary="Baking sessions, oven time and production costs."
    />
  );
}
