import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { BackLink } from "@/components/layout/BackLink";
import { PageHeader } from "@/components/layout/PageHeader";
import { SessionEditor } from "@/features/baking/components/SessionEditor";
import { sessionLabel } from "@/features/baking/components/SessionList";
import { getSession, getSessionEditorData } from "@/features/baking/queries";
import { sessionIdSchema } from "@/features/baking/schemas";
import { requireAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Edit baking session" };

/** Only drafts can be edited; any other session opens read-only. */
export default async function EditBakingSessionPage({ params }: PageProps<"/baking/[id]/edit">) {
  await requireAdmin();
  const id = sessionIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const session = await getSession(id.data);
  if (!session) notFound();
  if (session.status !== "DRAFT") redirect(`/baking/${session.id}`);
  const data = await getSessionEditorData({
    ovenRate: session.ovenRateSnapshot,
    keepVersionIds: session.items.map((item) => item.recipeVersionId),
  });

  return (
    <>
      <BackLink href={`/baking/${session.id}`}>{sessionLabel(session)}</BackLink>
      <PageHeader
        title="Edit draft"
        description="Saving replaces the draft's cookie types and estimate. It still uses no stock."
      />
      <SessionEditor
        mode="edit"
        {...data}
        sessionId={session.id}
        lockVersion={session.lockVersion}
        defaultValues={{
          bakedOn: session.bakedOn,
          ovenHours: String(Math.floor(session.ovenMinutes / 60)),
          ovenMinutes: String(session.ovenMinutes % 60),
          ovenTemperatureC: session.ovenTemperatureC?.toString() ?? "",
          preheatMinutes: session.preheatMinutes?.toString() ?? "",
          notes: session.notes ?? "",
          items: session.items.map((item) => ({
            recipeVersionId: item.recipeVersionId,
            cookieWeightG: item.cookieWeightG,
            cookiesProduced: String(item.cookiesProduced),
            wasteCount: String(item.wasteCount),
          })),
        }}
      />
    </>
  );
}
