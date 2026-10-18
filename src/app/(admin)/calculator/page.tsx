import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/layout/SectionPlaceholder";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Calculator" };

export default async function CalculatorPage() {
  await requireAdmin();
  return (
    <SectionPlaceholder
      title="Calculator"
      milestone="M6"
      summary="Scale a recipe to any number and size of cookies."
    />
  );
}
