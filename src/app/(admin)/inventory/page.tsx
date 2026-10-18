import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/layout/SectionPlaceholder";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Inventory" };

export default async function InventoryPage() {
  await requireAdmin();
  return (
    <SectionPlaceholder
      title="Inventory"
      milestone="M3"
      summary="Ingredients, pack sizes, purchases and stock levels."
    />
  );
}
