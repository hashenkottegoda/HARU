"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Ban, LoaderCircle } from "lucide-react";
import { FormAlert } from "@/components/forms/FormAlert";
import { Button } from "@/components/ui/button";
import { cancelBakingDraft } from "../actions";

/**
 * Cancels a draft after an inline confirmation (no browser dialog). A cancelled session is kept,
 * read-only, and never consumes stock.
 */
export function CancelDraftButton({
  sessionId,
  lockVersion,
}: {
  sessionId: string;
  lockVersion: number;
}) {
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<{ message: string } | null>(null);
  const question = useRef<HTMLParagraphElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // Focus follows the swap, so it never drops to <body>: into the question, and back.
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    (confirming ? question.current : trigger.current)?.focus();
  }, [confirming]);
  const toggle = (next: boolean) => {
    moved.current = true;
    setConfirming(next);
  };

  if (!confirming) {
    return (
      <Button ref={trigger} type="button" variant="outline" onClick={() => toggle(true)}>
        <Ban aria-hidden="true" />
        Cancel draft
      </Button>
    );
  }
  return (
    <div
      role="group"
      aria-label="Cancel this draft"
      className="flex w-full flex-col gap-3 rounded-xl border-2 border-destructive bg-card p-4"
    >
      <p ref={question} tabIndex={-1} className="font-semibold">
        Cancel this draft? It is kept for the record but can&apos;t be edited or confirmed again.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="destructive"
          disabled={pending}
          aria-busy={pending || undefined}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const result = await cancelBakingDraft({ sessionId, lockVersion });
              if (!result.ok) setError({ message: result.message });
            })
          }
        >
          {pending ? (
            <LoaderCircle aria-hidden="true" className="animate-spin" />
          ) : (
            <Ban aria-hidden="true" />
          )}
          Yes, cancel draft
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => {
            toggle(false);
            setError(null);
          }}
        >
          Keep draft
        </Button>
      </div>
      <FormAlert error={error} />
    </div>
  );
}
