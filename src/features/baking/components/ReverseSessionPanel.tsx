"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { LoaderCircle, Undo2 } from "lucide-react";
import { FormAlert } from "@/components/forms/FormAlert";
import { FormField } from "@/components/forms/FormField";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { reverseBakingSession } from "../actions";

/**
 * Reverses a confirmed session (§6.3): returns its stock through linked reversal movements. A
 * reason is required. Destructive styling, always with text and an icon (CLAUDE.md).
 */
export function ReverseSessionPanel({ sessionId }: { sessionId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [error, setError] = useState<{ message: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    (open ? heading.current : trigger.current)?.focus();
  }, [open]);
  const toggle = (next: boolean) => {
    moved.current = true;
    setOpen(next);
    setError(null);
    setFieldError(undefined);
  };

  if (!open) {
    return (
      <Button ref={trigger} type="button" variant="outline" onClick={() => toggle(true)}>
        <Undo2 aria-hidden="true" />
        Reverse session
      </Button>
    );
  }
  return (
    <section
      aria-labelledby="reverse-heading"
      className="flex w-full flex-col gap-4 rounded-xl border-2 border-destructive bg-card p-4"
    >
      <h2 id="reverse-heading" ref={heading} tabIndex={-1} className="text-xl text-destructive">
        Reverse this session?
      </h2>
      <p>
        Every ingredient it used goes back into stock at the cost it was taken at. The session and
        its costs are kept, marked reversed. You can then duplicate it as a new draft to record it
        correctly.
      </p>
      <FormField id="reversal-reason" label="Reason" error={fieldError}>
        {(control) => (
          <Textarea
            {...control}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={2}
          />
        )}
      </FormField>
      <FormAlert error={error} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="destructive"
          disabled={pending}
          aria-busy={pending || undefined}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              setFieldError(undefined);
              const result = await reverseBakingSession({ sessionId, reason });
              if (result.ok) return;
              const message = result.fieldErrors?.reason?.[0];
              if (message) {
                setFieldError(message);
                document.getElementById("reversal-reason")?.focus();
              } else {
                setError({ message: result.message });
              }
            })
          }
        >
          {pending ? (
            <LoaderCircle aria-hidden="true" className="animate-spin" />
          ) : (
            <Undo2 aria-hidden="true" />
          )}
          Yes, reverse and return stock
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => toggle(false)}>
          Keep it
        </Button>
      </div>
    </section>
  );
}
