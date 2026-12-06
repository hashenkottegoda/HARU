"use client";

import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CircleAlert, CircleCheck } from "lucide-react";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { Input } from "@/components/ui/input";
import { saveOvenRate } from "../actions";
import { ovenRateSchema, toInputRate, type OvenRateInput } from "../schemas";

type Status = { kind: "saved"; rate: string } | { kind: "error"; message: string } | null;

export function OvenRateForm({ initialRate }: { initialRate: string }) {
  const [status, setStatus] = useState<Status>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    // Field errors focus the field; other failures focus this message, so keyboard focus
    // never drops to <body> after the disabled submit button.
    if (status?.kind === "error") errorRef.current?.focus();
  }, [status]);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<OvenRateInput>({
    resolver: zodResolver(ovenRateSchema),
    defaultValues: { ovenRate: toInputRate(initialRate) },
  });

  const onSubmit = handleSubmit(async (values) => {
    setStatus(null);
    const result = await saveOvenRate(values);
    if (result.ok) {
      const rate = toInputRate(result.data.ovenRate);
      reset({ ovenRate: rate });
      setStatus({ kind: "saved", rate });
      return;
    }
    const fieldMessage = result.fieldErrors?.ovenRate?.[0];
    if (fieldMessage) setError("ovenRate", { message: fieldMessage }, { shouldFocus: true });
    else setStatus({ kind: "error", message: result.message });
  });

  return (
    <form noValidate method="post" onSubmit={onSubmit} className="flex max-w-md flex-col gap-5">
      <FormField
        id="ovenRate"
        label="Oven rate (Rs. per hour)"
        description="Used for baking sessions created after you save. Existing sessions keep the rate they were created with."
        error={errors.ovenRate?.message}
      >
        {(control) => (
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="font-semibold text-muted-foreground">
              Rs.
            </span>
            <Input
              {...control}
              {...register("ovenRate")}
              inputMode="decimal"
              autoComplete="off"
              className="max-w-40 text-right tabular-nums"
            />
          </div>
        )}
      </FormField>
      <div className="flex flex-wrap items-center gap-4">
        <SubmitButton pending={isSubmitting}>Save oven rate</SubmitButton>
        <p role="status" className="min-w-0">
          {status?.kind === "saved" && (
            <span className="flex items-center gap-1.5 font-semibold text-success">
              <CircleCheck aria-hidden="true" className="size-5 shrink-0" />
              Saved: Rs. {status.rate} per hour
            </span>
          )}
        </p>
      </div>
      {status?.kind === "error" && (
        <p
          ref={errorRef}
          role="alert"
          tabIndex={-1}
          className="flex items-start gap-2 font-semibold text-destructive"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          {status.message}
        </p>
      )}
    </form>
  );
}
