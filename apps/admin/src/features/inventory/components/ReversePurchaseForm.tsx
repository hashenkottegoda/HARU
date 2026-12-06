"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Undo2 } from "lucide-react";
import type { z } from "zod";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { applyFieldErrors } from "@/components/forms/server-errors";
import { useResetOnReturn } from "@/components/forms/use-reset-on-return";
import { Textarea } from "@/components/ui/textarea";
import { reversePurchase } from "../actions";
import { reversePurchaseSchema } from "../schemas";
import { FormAlert } from "@/components/forms/FormAlert";

type Values = z.input<typeof reversePurchaseSchema>;

export function ReversePurchaseForm({
  purchaseId,
  ingredientId,
}: {
  purchaseId: string;
  ingredientId: string;
}) {
  const router = useRouter();
  const [formError, setFormError] = useState<{ message: string } | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    getValues,
    reset,
    formState: { errors, isSubmitting, isSubmitSuccessful },
  } = useForm<Values, unknown, z.output<typeof reversePurchaseSchema>>({
    resolver: zodResolver(reversePurchaseSchema),
    defaultValues: { purchaseId, reason: "" },
  });
  useResetOnReturn(isSubmitSuccessful, () => {
    reset({ purchaseId, reason: "" });
    setFormError(null);
  });

  const onSubmit = handleSubmit(async () => {
    setFormError(null);
    const result = await reversePurchase(getValues());
    if (result.ok) {
      router.push(`/inventory/${ingredientId}?recorded=reversal`);
      return;
    }
    if (!applyFieldErrors(setError, result.fieldErrors, ["reason"])) {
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
      <FormAlert error={formError} />
      <FormField
        id="reason"
        label="Reason"
        description="Kept in the stock ledger with the reversal."
        error={errors.reason?.message}
      >
        {(control) => <Textarea {...control} {...register("reason")} rows={3} />}
      </FormField>
      <div>
        <SubmitButton
          variant="destructive"
          pending={isSubmitting || isSubmitSuccessful}
          pendingLabel="Reversing…"
        >
          <Undo2 aria-hidden="true" />
          Reverse purchase
        </SubmitButton>
      </div>
    </form>
  );
}
