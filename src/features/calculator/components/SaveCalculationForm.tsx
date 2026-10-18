"use client";

import { useState } from "react";
import Link from "next/link";
import { CircleCheck } from "lucide-react";
import { FormAlert } from "@/components/forms/FormAlert";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { Input } from "@/components/ui/input";
import { saveCalculation } from "../actions";

type SaveCalculationFormProps = {
  recipeVersionId: string;
  /** As typed; the server validates them again and recomputes every total. */
  cookies: string;
  cookieWeightG: string;
  expectedOvenMinutes: string;
};

/** Saves the inputs; the server recomputes and keeps a snapshot that never changes (D-40). */
export function SaveCalculationForm({
  recipeVersionId,
  cookies,
  cookieWeightG,
  expectedOvenMinutes,
}: SaveCalculationFormProps) {
  // One key per save: a double click or a retried request saves one calculation (ARCH §6.4).
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string } | null>(null);
  const [nameError, setNameError] = useState<string | undefined>();
  const [saved, setSaved] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    setNameError(undefined);
    setSaved(null);
    try {
      const result = await saveCalculation({
        idempotencyKey,
        recipeVersionId,
        cookies,
        cookieWeightG,
        expectedOvenMinutes,
        name,
      });
      if (result.ok) {
        setSaved(result.data.calculationId);
        setName("");
        setIdempotencyKey(crypto.randomUUID());
      } else if (result.fieldErrors?.name?.[0]) {
        setNameError(result.fieldErrors.name[0]);
      } else {
        setError({ message: result.message });
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      noValidate
      method="post"
      aria-label="Save calculation"
      onSubmit={(event) => {
        onSubmit(event).catch(() => {
          // A thrown action (network or server error): say so instead of doing nothing.
          setPending(false);
          setError({
            message: "The calculation couldn't be saved. Check your connection and try again.",
          });
        });
      }}
      className="flex flex-col gap-4 rounded-xl border bg-card p-4"
    >
      <FormAlert error={error} />
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1 basis-64">
          <FormField
            id="calculation-name"
            label="Name"
            optional
            description="e.g. Saturday market. Saved costs stay as they are when prices change."
            error={nameError}
          >
            {(control) => (
              <Input
                {...control}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setSaved(null);
                }}
                autoComplete="off"
              />
            )}
          </FormField>
        </div>
        <SubmitButton pending={pending}>Save calculation</SubmitButton>
      </div>
      {saved && (
        <p role="status" className="flex items-center gap-2 font-semibold text-success">
          <CircleCheck aria-hidden="true" className="size-5 shrink-0" />
          Calculation saved.{" "}
          <Link
            href={`/calculator/${saved}`}
            className="text-primary-strong underline underline-offset-4"
          >
            View it
          </Link>
        </p>
      )}
    </form>
  );
}
