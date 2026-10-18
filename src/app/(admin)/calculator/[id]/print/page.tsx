import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/layout/BackLink";
import { Button } from "@/components/ui/button";
import { PrintSheet, sheetText } from "@/features/calculator/components/PrintSheet";
import { SheetActions } from "@/features/calculator/components/SheetActions";
import { getCalculation, sheetFromCalculation } from "@/features/calculator/queries";
import { calculationIdSchema, calculatorParamsSchema } from "@/features/calculator/schemas";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Recipe sheet" };

/** A saved calculation's sheet, from its snapshot (D-40). */
export default async function SavedSheetPage({
  params,
  searchParams,
}: PageProps<"/calculator/[id]/print">) {
  await requireAdmin();
  const id = calculationIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const calculation = await getCalculation(id.data);
  if (!calculation) notFound();
  const { costs } = calculatorParamsSchema.parse(await searchParams);
  const sheet = sheetFromCalculation(calculation);

  return (
    <>
      <div className="print:hidden">
        <BackLink href={`/calculator/${calculation.id}`}>{sheet.title}</BackLink>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <SheetActions title={sheet.title} text={sheetText(sheet, costs)} />
        <Button asChild variant="ghost">
          <Link href={`/calculator/${calculation.id}/print${costs ? "" : "?costs=1"}`} replace>
            {costs ? "Hide costs" : "Show costs"}
          </Link>
        </Button>
      </div>
      <PrintSheet sheet={sheet} showCosts={costs} />
    </>
  );
}
