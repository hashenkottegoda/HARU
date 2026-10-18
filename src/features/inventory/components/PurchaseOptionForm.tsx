"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CircleCheck, Plus } from "lucide-react";
import { z } from "zod";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { applyFieldErrors } from "@/components/forms/server-errors";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { INPUT_UNITS, INPUT_UNIT_LABEL, type BaseUnit, type InputUnit } from "@/lib/units";
import { addPurchaseOption, updatePurchaseOption } from "../actions";
import { addPurchaseOptionSchema, toInputMoney } from "../schemas";
import { FormAlert } from "@/components/forms/FormAlert";

// The id fields aren't typed by the user; the form validates the rest.
const formSchema = addPurchaseOptionSchema;
type Values = z.input<typeof formSchema>;

const FIELDS = ["label", "packSize", "packUnit", "latestPrice"];

type PurchaseOptionFormProps = {
  ingredientId: string;
  baseUnit: BaseUnit;
  /** Present when editing an existing pack size. */
  option?: { id: string; label: string; packSize: string; latestPrice: string | null };
};

export function PurchaseOptionForm({ ingredientId, baseUnit, option }: PurchaseOptionFormProps) {
  const router = useRouter();
  const units = INPUT_UNITS[baseUnit] as readonly InputUnit[];
  const [formError, setFormError] = useState<{ message: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const empty: Values = {
    ingredientId,
    label: option?.label ?? "",
    packSize: option?.packSize ?? "",
    packUnit: units[0] ?? "g",
    latestPrice: toInputMoney(option?.latestPrice ?? null),
  };
  const {
    register,
    handleSubmit,
    setError,
    reset,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<Values, unknown, z.output<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: empty,
  });

  const onSubmit = handleSubmit(async () => {
    setFormError(null);
    setSaved(false);
    const { ingredientId: _ignored, ...values } = getValues();
    const result = option
      ? await updatePurchaseOption({ ...values, optionId: option.id })
      : await addPurchaseOption({ ...values, ingredientId });
    if (result.ok) {
      if (option) {
        router.push(`/inventory/${ingredientId}`);
      } else {
        reset(empty);
        setSaved(true);
      }
      return;
    }
    if (!applyFieldErrors(setError, result.fieldErrors, FIELDS)) {
      setFormError({ message: result.message });
    }
  });

  const prefix = option ? "option" : "new-option";
  return (
    <form
      noValidate
      method="post"
      aria-label={option ? "Edit pack size" : "Add a pack size"}
      onSubmit={onSubmit}
      className="flex flex-col gap-4"
    >
      <FormAlert error={formError} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id={`${prefix}-packSize`} label="Pack size" error={errors.packSize?.message}>
          {(control) => (
            <div className="flex gap-2">
              <Input
                {...control}
                {...register("packSize")}
                inputMode="decimal"
                autoComplete="off"
                className="min-w-0 flex-1 text-right tabular-nums"
              />
              <NativeSelect
                aria-label="Pack size unit"
                aria-invalid={errors.packUnit ? true : undefined}
                {...register("packUnit")}
                className="w-28"
              >
                {units.map((unit) => (
                  <option key={unit} value={unit}>
                    {INPUT_UNIT_LABEL[unit]}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
        </FormField>
        <FormField
          id={`${prefix}-latestPrice`}
          label="Latest price per pack (Rs.)"
          optional
          error={errors.latestPrice?.message}
        >
          {(control) => (
            <Input
              {...control}
              {...register("latestPrice")}
              inputMode="decimal"
              autoComplete="off"
              className="text-right tabular-nums"
            />
          )}
        </FormField>
      </div>
      <FormField
        id={`${prefix}-label`}
        label="Label"
        description='e.g. "Anchor 1 kg" or the shop it comes from.'
        optional
        error={errors.label?.message}
      >
        {(control) => <Input {...control} {...register("label")} autoComplete="off" />}
      </FormField>
      {errors.packUnit?.message && (
        <p className="text-sm font-semibold text-destructive">{errors.packUnit.message}</p>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <SubmitButton pending={isSubmitting} variant={option ? "default" : "outline"}>
          {option ? (
            "Save pack size"
          ) : (
            <>
              <Plus aria-hidden="true" />
              Add pack size
            </>
          )}
        </SubmitButton>
        <p role="status" className="min-w-0">
          {saved && (
            <span className="flex items-center gap-1.5 font-semibold text-success">
              <CircleCheck aria-hidden="true" className="size-5 shrink-0" />
              Pack size added.
            </span>
          )}
        </p>
      </div>
    </form>
  );
}
