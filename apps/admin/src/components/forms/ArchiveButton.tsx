"use client";

import { useState, useTransition } from "react";
import { Archive, ArchiveRestore, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@haru/domain/action-result";
import { FormAlert } from "./FormAlert";

type ArchiveButtonProps = {
  archived: boolean;
  /** e.g. "Butter" or "500 g pack": used in the accessible name. */
  itemLabel: string;
  onToggle: (archived: boolean) => Promise<ActionResult<unknown>>;
};

/** Archive or restore. Nothing is deleted; archived items are only hidden from pickers. */
export function ArchiveButton({ archived, itemLabel, onToggle }: ArchiveButtonProps) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<{ message: string } | null>(null);
  const label = archived ? "Restore" : "Archive";
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        aria-busy={pending || undefined}
        aria-label={`${label} ${itemLabel}`}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result = await onToggle(!archived);
            if (!result.ok) setError({ message: result.message });
          })
        }
      >
        {pending ? (
          <LoaderCircle aria-hidden="true" className="animate-spin" />
        ) : archived ? (
          <ArchiveRestore aria-hidden="true" />
        ) : (
          <Archive aria-hidden="true" />
        )}
        {label}
      </Button>
      <FormAlert error={error} />
    </div>
  );
}
