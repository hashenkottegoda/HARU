import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { CookieTypeForm } from "@/features/recipes/components/CookieTypeForm";
import { CookieTypeImageForm } from "@/features/recipes/components/CookieTypeImageForm";
import { getCookieType } from "@/features/recipes/queries";
import { recipeIdSchema } from "@/features/recipes/schemas";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Edit cookie type" };

export default async function EditCookieTypePage({ params }: PageProps<"/recipes/[id]/edit">) {
  await requireAdmin();
  const id = recipeIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const cookieType = await getCookieType(id.data);
  if (!cookieType) notFound();

  return (
    <>
      <BackLink href={`/recipes/${cookieType.id}`}>{cookieType.name}</BackLink>
      <PageHeader
        title="Edit cookie type"
        description="The name and description aren't versioned: every recipe version shows the new ones."
      />
      <div className="rounded-xl border bg-card p-5 sm:p-6">
        <CookieTypeForm
          defaultValues={{
            recipeId: cookieType.id,
            name: cookieType.name,
            description: cookieType.description ?? "",
          }}
        />
      </div>
      <section
        aria-labelledby="image-heading"
        className="mt-6 rounded-xl border bg-card p-5 sm:p-6"
      >
        <h2 id="image-heading" className="mb-4 text-xl">
          Image
        </h2>
        <CookieTypeImageForm recipeId={cookieType.id} image={cookieType.image} />
      </section>
    </>
  );
}
