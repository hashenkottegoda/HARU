import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/layout/SectionPlaceholder";

export const metadata: Metadata = { title: "Inventory" };

export default function InventoryPage() {
  return (
    <SectionPlaceholder
      title="Inventory"
      milestone="M3"
      summary="Ingredients, pack sizes, purchases and stock levels."
    />
  );
}
