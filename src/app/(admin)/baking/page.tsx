import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/layout/SectionPlaceholder";

export const metadata: Metadata = { title: "Baking" };

export default function BakingPage() {
  return (
    <SectionPlaceholder
      title="Baking"
      milestone="M7"
      summary="Baking sessions, oven time and production costs."
    />
  );
}
