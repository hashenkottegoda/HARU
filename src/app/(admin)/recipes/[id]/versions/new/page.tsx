import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { listRecipeFormIngredients } from "@/features/inventory/queries";
import { RecipeForm, type EditorIngredient } from "@/features/recipes/components/RecipeForm";
import { getCookieType, getRecipeVersion } from "@/features/recipes/queries";
import { recipeIdSchema } from "@/features/recipes/schemas";
import { requireAdmin } from "@/lib/auth/guard";
import { INPUT_UNITS } from "@/lib/units";

export const metadata: Metadata = { title: "Edit recipe" };

export default async function NewRecipeVersionPage({
  params,
}: PageProps<"/recipes/[id]/versions/new">) {
  await requireAdmin();
  const id = recipeIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const cookieType = await getCookieType(id.data);
  if (!cookieType) notFound();
  const [current, active] = await Promise.all([
    cookieType.currentVersionId ? getRecipeVersion(cookieType.currentVersionId) : null,
    listRecipeFormIngredients(),
  ]);
  if (!current) notFound();

  // Ingredients archived since the current version was saved still show, so they can be removed.
  const activeIds = new Set(active.map((ingredient) => ingredient.id));
  const ingredients: EditorIngredient[] = [
    ...active,
    ...current.lines
      .filter((line) => !activeIds.has(line.ingredientId))
      .map((line) => ({
        id: line.ingredientId,
        name: line.name,
        baseUnit: line.baseUnit,
        gramsPerUnit: line.gramsPerUnit,
        unitCost: line.unitCost,
        costSource: line.costSource,
        archived: true,
      })),
  ];

  return (
    <>
      <BackLink href={`/recipes/${cookieType.id}`}>{cookieType.name}</BackLink>
      <PageHeader
        title="Edit recipe"
        description={`Starts from version ${current.versionNumber}. Saving creates version ${current.versionNumber + 1}; version ${current.versionNumber} stays as it is.`}
      />
      {cookieType.archived ? (
        <p className="rounded-lg bg-warning-bg px-4 py-3 font-semibold text-warning">
          This cookie type is archived. Restore it to edit the recipe.
        </p>
      ) : (
        <div className="rounded-xl border bg-card p-5 sm:p-6">
          <RecipeForm
            mode="version"
            recipeId={cookieType.id}
            baseVersionId={current.id}
            ingredients={ingredients}
            defaultValues={{
              // Quantities are shown in the base unit (g, ml or pieces).
              lines: current.lines.map((line) => ({
                ingredientId: line.ingredientId,
                qty: line.qty,
                unit: INPUT_UNITS[line.baseUnit][0],
                note: line.note ?? "",
              })),
              standardCookieWeightG: current.standardCookieWeightG,
              expectedYield: String(current.expectedYield),
              measuredDoughG: current.measuredDoughG ?? "",
              notes: current.notes ?? "",
            }}
          />
        </div>
      )}
    </>
  );
}
