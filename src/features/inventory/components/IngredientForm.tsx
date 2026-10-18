"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { FormErrorSummary } from "@/components/forms/FormErrorSummary";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { applyFieldErrors, summaryItems } from "@/components/forms/server-errors";
import { useResetOnReturn } from "@/components/forms/use-reset-on-return";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { BASE_UNITS, BASE_UNIT_LABEL } from "@/lib/units";
import { createIngredient, updateIngredient } from "../actions";
import { CATEGORIES, CATEGORY_LABEL, ingredientSchema } from "../schemas";
import { FormAlert } from "@/components/forms/FormAlert";

type Values = z.input<typeof ingredientSchema>;

const LABELS: Record<string, string> = {
  name: "Name",
  category: "Category",
  baseUnit: "Base unit",
  gramsPerUnit: "Grams per unit",
  lowStockThreshold: "Low-stock threshold",
  supplier: "Supplier",
  notes: "Notes",
};

type IngredientFormProps = {
  /** Present when editing. */
  ingredientId?: string;
  defaultValues?: Values;
  /** True once stock has moved: the base unit can no longer change (ARCH §5.2). */
  baseUnitLocked?: boolean;
};

const EMPTY: Values = {
  name: "",
  category: "OTHER",
  baseUnit: "G",
  gramsPerUnit: "",
  lowStockThreshold: "",
  supplier: "",
  notes: "",
};

export function IngredientForm({
  ingredientId,
  defaultValues = EMPTY,
  baseUnitLocked = false,
}: IngredientFormProps) {
  const router = useRouter();
  const [formError, setFormError] = useState<{ message: string } | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    control,
    getValues,
    reset,
    formState: { errors, isSubmitting, isSubmitSuccessful, submitCount },
  } = useForm<Values, unknown, z.output<typeof ingredientSchema>>({
    resolver: zodResolver(ingredientSchema),
    // The error summary takes focus after a failed submit (ARCH §7.5), not the first field.
    shouldFocusError: false,
    defaultValues,
  });
  useResetOnReturn(isSubmitSuccessful, () => {
    reset(defaultValues);
    setFormError(null);
  });
  const baseUnit = useWatch({ control, name: "baseUnit" });

  const onSubmit = handleSubmit(async () => {
    setFormError(null);
    // The raw form values go to the server, which validates them again (ARCH §9).
    const values = getValues();
    const result = ingredientId
      ? await updateIngredient({ ...values, ingredientId })
      : await createIngredient(values);
    if (result.ok) {
      router.push(`/inventory/${result.data.ingredientId}`);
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
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField id="category" label="Category" error={errors.category?.message}>
          {(control) => (
            <NativeSelect {...control} {...register("category")}>
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {CATEGORY_LABEL[category]}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        {baseUnitLocked ? (
          <div className="flex flex-col gap-2">
            <p className="text-base font-semibold">Base unit</p>
            <p id="baseUnit" className="flex h-11 items-center rounded-lg border bg-muted px-3">
              {BASE_UNIT_LABEL[defaultValues.baseUnit]}
            </p>
            <p className="text-sm text-muted-foreground">
              Locked: stock has already been recorded in this unit.
            </p>
          </div>
        ) : (
          <FormField
            id="baseUnit"
            label="Base unit"
            description="Stock, pack sizes and recipes use this unit. It is locked once stock is recorded."
            error={errors.baseUnit?.message}
          >
            {(control) => (
              <NativeSelect {...control} {...register("baseUnit")}>
                {BASE_UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {BASE_UNIT_LABEL[unit]}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
        )}
      </div>
      {baseUnit !== "G" && (
        <FormField
          id="gramsPerUnit"
          label={baseUnit === "PIECE" ? "Grams per piece" : "Grams per ml"}
          description={
            baseUnit === "PIECE"
              ? "Used for the dough weight, e.g. egg ≈ 50 g."
              : "Used for the dough weight. Leave empty for 1 g per ml (milk ≈ 1.03)."
          }
          optional={baseUnit === "ML"}
          error={errors.gramsPerUnit?.message}
        >
          {(control) => (
            <Input
              {...control}
              {...register("gramsPerUnit")}
              inputMode="decimal"
              autoComplete="off"
              className="max-w-40 text-right tabular-nums"
            />
          )}
        </FormField>
      )}
      <FormField
        id="lowStockThreshold"
        label={`Low-stock threshold (${baseUnit === "PIECE" ? "pieces" : baseUnit === "ML" ? "ml" : "g"})`}
        description="Shows a low-stock warning at or below this amount. Leave empty for no warning."
        optional
        error={errors.lowStockThreshold?.message}
      >
        {(control) => (
          <Input
            {...control}
            {...register("lowStockThreshold")}
            inputMode="decimal"
            autoComplete="off"
            className="max-w-40 text-right tabular-nums"
          />
        )}
      </FormField>
      <FormField id="supplier" label="Supplier" optional error={errors.supplier?.message}>
        {(control) => <Input {...control} {...register("supplier")} autoComplete="off" />}
      </FormField>
      <FormField id="notes" label="Notes" optional error={errors.notes?.message}>
        {(control) => <Textarea {...control} {...register("notes")} rows={3} />}
      </FormField>
      <div>
        <SubmitButton pending={isSubmitting || isSubmitSuccessful}>
          {ingredientId ? "Save changes" : "Add ingredient"}
        </SubmitButton>
      </div>
    </form>
  );
}
