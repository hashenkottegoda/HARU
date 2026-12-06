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
import { Decimal, parseDecimal } from "@haru/domain/decimal";
import { formatLKR } from "@haru/domain/money";
import {
  INPUT_UNITS,
  INPUT_UNIT_LABEL,
  formatQty,
  formatUnitCost,
  type BaseUnit,
  type InputUnit,
} from "@/lib/units";
import { recordStockChange } from "../actions";
import {
  STOCK_CHANGE_LABEL,
  baseQtyFromInput,
  costPerLabel,
  stockChangeSchema,
  type StockChangeKind,
} from "../schemas";
import { applyIncoming, applyOutgoing } from "../stock.calc";
import { FormAlert } from "@/components/forms/FormAlert";

type Values = z.input<typeof stockChangeSchema>;

const LABELS: Record<string, string> = {
  kind: "What happened",
  qty: "Quantity",
  unit: "Unit",
  costPer: "Cost",
  reason: "Reason",
};

type StockChangeFormProps = {
  ingredient: {
    id: string;
    name: string;
    baseUnit: BaseUnit;
    stockQty: string;
    avgUnitCost: string | null;
  };
  kinds: readonly StockChangeKind[];
  initialKind: StockChangeKind;
  /** Rs per base unit used when a positive adjustment leaves the cost empty (WAC or latest price). */
  defaultUnitCost: string | null;
};

export function StockChangeForm({
  ingredient,
  kinds,
  initialKind,
  defaultUnitCost,
}: StockChangeFormProps) {
  const router = useRouter();
  const [formError, setFormError] = useState<{ message: string } | null>(null);
  const units = INPUT_UNITS[ingredient.baseUnit] as readonly InputUnit[];
  const makeDefaults = (): Values => ({
    idempotencyKey: crypto.randomUUID(),
    ingredientId: ingredient.id,
    kind: initialKind,
    qty: "",
    unit: units[0] ?? "g",
    costPer: "",
    reason: "",
  });
  const [initialValues] = useState(makeDefaults);
  const {
    register,
    handleSubmit,
    setError,
    control,
    getValues,
    reset,
    formState: { errors, isSubmitting, isSubmitSuccessful, submitCount },
  } = useForm<Values, unknown, z.output<typeof stockChangeSchema>>({
    resolver: zodResolver(stockChangeSchema),
    // The error summary takes focus after a failed submit (ARCH §7.5), not the first field.
    shouldFocusError: false,
    defaultValues: initialValues,
  });
  useResetOnReturn(isSubmitSuccessful, () => {
    reset(makeDefaults());
    setFormError(null);
  });
  const values = useWatch({ control });
  const incoming = values.kind === "OPENING" || values.kind === "ADJUSTMENT_IN";
  const per = costPerLabel(values.unit ?? units[0] ?? "g");

  const onSubmit = handleSubmit(async () => {
    setFormError(null);
    const result = await recordStockChange(getValues());
    if (result.ok) {
      router.push(`/inventory/${ingredient.id}?recorded=stock`);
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
      <fieldset className="flex flex-col gap-1">
        <legend id="kind" tabIndex={-1} className="mb-2 text-base font-semibold">
          What happened
        </legend>
        {kinds.map((kind) => (
          <label key={kind} className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="radio"
              value={kind}
              {...register("kind")}
              className="size-5 shrink-0 accent-primary"
            />
            <span>{STOCK_CHANGE_LABEL[kind]}</span>
          </label>
        ))}
      </fieldset>

      <FormField
        id="qty"
        label="Quantity"
        description={`In stock: ${formatQty(ingredient.stockQty, ingredient.baseUnit)}`}
        error={errors.qty?.message ?? errors.unit?.message}
      >
        {(control) => (
          <div className="flex max-w-sm gap-2">
            <Input
              {...control}
              {...register("qty")}
              inputMode="decimal"
              autoComplete="off"
              className="min-w-0 flex-1 text-right tabular-nums"
            />
            <NativeSelect
              id="unit"
              aria-label="Quantity unit"
              {...register("unit")}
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

      {incoming && (
        <FormField
          id="costPer"
          label={`Cost per ${per} (Rs.)`}
          optional={values.kind === "ADJUSTMENT_IN"}
          description={
            values.kind === "ADJUSTMENT_IN"
              ? defaultUnitCost
                ? `Leave empty to use ${formatUnitCost(defaultUnitCost, ingredient.baseUnit)}.`
                : "No price is known yet, so enter the cost."
              : "What this stock cost, e.g. from the last receipt."
          }
          error={errors.costPer?.message}
        >
          {(control) => (
            <Input
              {...control}
              {...register("costPer")}
              inputMode="decimal"
              autoComplete="off"
              className="max-w-52 text-right tabular-nums"
            />
          )}
        </FormField>
      )}

      {values.kind !== "OPENING" && (
        <FormField
          id="reason"
          label="Reason"
          description="Kept in the stock ledger, e.g. “Weekly count” or “Dropped a bag”."
          error={errors.reason?.message}
        >
          {(control) => <Textarea {...control} {...register("reason")} rows={2} />}
        </FormField>
      )}

      <ChangePreview ingredient={ingredient} values={values} defaultUnitCost={defaultUnitCost} />

      <div>
        <SubmitButton pending={isSubmitting || isSubmitSuccessful}>
          {STOCK_CHANGE_LABEL[values.kind ?? initialKind]}
        </SubmitButton>
      </div>
    </form>
  );
}

/** Live preview only; the server recomputes under a row lock. */
function ChangePreview({
  ingredient,
  values,
  defaultUnitCost,
}: {
  ingredient: StockChangeFormProps["ingredient"];
  values: Partial<Values>;
  defaultUnitCost: string | null;
}) {
  const unit = ingredient.baseUnit;
  const qtyText = baseQtyFromInput(values.qty ?? "", values.unit ?? "g");
  const before = {
    stockQty: new Decimal(ingredient.stockQty),
    avgUnitCost: ingredient.avgUnitCost === null ? null : new Decimal(ingredient.avgUnitCost),
  };
  let text: string | null = null;
  if (qtyText) {
    const qty = new Decimal(qtyText);
    if (values.kind === "OPENING" || values.kind === "ADJUSTMENT_IN") {
      const typed = parseDecimal(values.costPer ?? "");
      const perBase = typed
        ? typed.div(costPerLabel(values.unit ?? "g") === "piece" ? 1 : 1000)
        : defaultUnitCost && values.kind === "ADJUSTMENT_IN"
          ? new Decimal(defaultUnitCost)
          : null;
      if (perBase) {
        const after = applyIncoming(before, { qty, totalCost: qty.times(perBase) });
        text = `Stock ${formatQty(before.stockQty, unit)} → ${formatQty(after.stockAfter, unit)}, value +${formatLKR(after.valueDelta)}, average cost ${formatUnitCost(after.avgUnitCostAfter, unit)}.`;
      }
    } else {
      const result = applyOutgoing(before, qty);
      text = result.ok
        ? `Stock ${formatQty(before.stockQty, unit)} → ${formatQty(result.change.stockAfter, unit)}, value ${formatLKR(result.change.valueDelta)}.`
        : result.code === "INSUFFICIENT_STOCK"
          ? `Only ${formatQty(before.stockQty, unit)} in stock. Stock can't go below 0.`
          : null;
    }
  }
  return (
    <p aria-live="polite" className="min-h-6 rounded-lg bg-muted px-3 py-2 tabular-nums">
      {text ?? "Enter a quantity to see the new stock."}
    </p>
  );
}
