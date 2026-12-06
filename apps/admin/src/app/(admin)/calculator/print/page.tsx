import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/layout/BackLink";
import { Button } from "@/components/ui/button";
import { PrintSheet, sheetText } from "@/features/calculator/components/PrintSheet";
import { SheetActions } from "@/features/calculator/components/SheetActions";
import { getTemporarySheet } from "@/features/calculator/queries";
import { calculatorParamsSchema } from "@/features/calculator/schemas";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Recipe sheet" };

/** A temporary calculation's sheet: recomputed on the server from the validated URL. */
export default async function TemporarySheetPage({ searchParams }: PageProps<"/calculator/print">) {
  await requireAdmin();
  const params = calculatorParamsSchema.parse(await searchParams);
  const sheet = await getTemporarySheet(params);
  if (!sheet) notFound();
  const query = new URLSearchParams({
    type: params.type ?? "",
    version: params.version ?? "",
    cookies: params.cookies ?? "",
    weight: params.weight ?? "",
    ...(params.oven && { oven: params.oven }),
  });
  const toggle = new URLSearchParams(query);
  if (!params.costs) toggle.set("costs", "1");

  return (
    <>
      <div className="print:hidden">
        <BackLink href={`/calculator?${query.toString()}`}>Calculator</BackLink>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <SheetActions title={sheet.title} text={sheetText(sheet, params.costs)} />
        <Button asChild variant="ghost">
          <Link href={`/calculator/print?${toggle.toString()}`} replace>
            {params.costs ? "Hide costs" : "Show costs"}
          </Link>
        </Button>
      </div>
      <PrintSheet sheet={sheet} showCosts={params.costs} />
    </>
  );
}
