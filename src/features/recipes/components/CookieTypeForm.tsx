"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { FormAlert } from "@/components/forms/FormAlert";
import { FormErrorSummary } from "@/components/forms/FormErrorSummary";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { applyFieldErrors, summaryItems } from "@/components/forms/server-errors";
import { useResetOnReturn } from "@/components/forms/use-reset-on-return";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { updateCookieType } from "../actions";
import { updateCookieTypeSchema } from "../schemas";

type Values = z.input<typeof updateCookieTypeSchema>;

const LABELS: Record<string, string> = { name: "Name", description: "Description" };

/** Name and description of a cookie type. Not versioned: the recipe is edited separately. */
export function CookieTypeForm({ defaultValues }: { defaultValues: Values }) {
  const router = useRouter();
  const [formError, setFormError] = useState<{ message: string } | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    getValues,
    reset,
    formState: { errors, isSubmitting, isSubmitSuccessful, submitCount },
  } = useForm<Values, unknown, z.output<typeof updateCookieTypeSchema>>({
    resolver: zodResolver(updateCookieTypeSchema),
    defaultValues,
    // The error summary takes focus after a failed submit (ARCH §7.5), not the first field.
    shouldFocusError: false,
  });
  useResetOnReturn(isSubmitSuccessful, () => {
    reset(defaultValues);
    setFormError(null);
  });

  const onSubmit = handleSubmit(async () => {
    setFormError(null);
    // The raw form values go to the server, which validates them again (ARCH §9).
    const result = await updateCookieType(getValues());
    if (result.ok) {
      router.push(`/recipes/${result.data.recipeId}`);
      return;
    }
    if (!applyFieldErrors(setError, result.fieldErrors, Object.keys(LABELS))) {
      setFormError({ message: result.message });
    }
    throw new Error(result.code);
  });

  return (
    <form
      noValidate
      method="post"
      onSubmit={(event) => {
        onSubmit(event).catch(() => {});
      }}
      className="flex max-w-2xl flex-col gap-5"
    >
      <FormErrorSummary errors={summaryItems(errors, LABELS)} submitCount={submitCount} />
      <FormAlert error={formError} />
      <FormField id="name" label="Name" error={errors.name?.message}>
        {(control) => <Input {...control} {...register("name")} autoComplete="off" />}
      </FormField>
      <FormField id="description" label="Description" optional error={errors.description?.message}>
        {(control) => <Textarea {...control} {...register("description")} rows={3} />}
      </FormField>
      <div>
        <SubmitButton pending={isSubmitting || isSubmitSuccessful}>Save changes</SubmitButton>
      </div>
    </form>
  );
}
