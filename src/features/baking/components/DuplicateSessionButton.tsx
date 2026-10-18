"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, LoaderCircle } from "lucide-react";
import { FormAlert } from "@/components/forms/FormAlert";
import { Button } from "@/components/ui/button";
import { duplicateBakingSession } from "../actions";

/** "Duplicate as new draft" (§6.3): opens the linked draft to fix and confirm. */
export function DuplicateSessionButton({ sessionId }: { sessionId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<{ message: string } | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        disabled={pending}
        aria-busy={pending || undefined}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result = await duplicateBakingSession({ sessionId });
            if (result.ok) router.push(`/baking/${result.data.sessionId}/edit`);
            else setError({ message: result.message });
          })
        }
      >
        {pending ? (
          <LoaderCircle aria-hidden="true" className="animate-spin" />
        ) : (
          <Copy aria-hidden="true" />
        )}
        Duplicate as new draft
      </Button>
      <FormAlert error={error} />
    </div>
  );
}
