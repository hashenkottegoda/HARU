import type { Metadata } from "next";
import { SectionPlaceholder } from "@/components/layout/SectionPlaceholder";

export const metadata: Metadata = { title: "Calculator" };

export default function CalculatorPage() {
  return (
    <SectionPlaceholder
      title="Calculator"
      milestone="M6"
      summary="Scale a recipe to any number and size of cookies."
    />
  );
}
