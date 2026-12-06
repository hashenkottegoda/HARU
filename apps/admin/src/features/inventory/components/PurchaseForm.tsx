"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { TriangleAlert } from "lucide-react";
import type { z } from "zod";
import { CheckboxField } from "@/components/forms/CheckboxField";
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
  type InputUnit,
} from "@/lib/units";
import { recordPurchase } from "../actions";
import type { PurchaseFormIngredient } from "../queries";
import { MAX_PACKS, baseQtyFromInput, recordPurchaseSchema, toInputMoney } from "../schemas";
import { applyIncoming, purchaseTotals } from "../stock.calc";
import { FormAlert } from "@/components/forms/FormAlert";

type Values = z.input<typeof recordPurchaseSchema>;

const LABELS: Record<string, string> = {
  ingredientId: "Ingredient",
  purchaseOptionId: "Pack size",
  newPackSize: "New pack size",
  newPackUnit: "New pack size unit",
  newPackLabel: "Label",
  packs: "Number of packs",
  pricePerPack: "Price per pack",
  confirmPriceChange: "Price change",
  purchasedOn: "Purchase date",
  supplier: "Supplier",
  notes: "Notes",
};

type PurchaseFormProps = {
  ingredients: PurchaseFormIngredient[];
  initialIngredientId?: string;
  /** Today in Asia/Colombo, from the server, so the date never depends on the device clock. */
  today: string;
};

function pickOption(ingredient: PurchaseFormIngredient | undefined) {
  const option = ingredient?.options[0];
  return {
    purchaseOptionId: option?.id ?? "new",
    pricePerPack: toInputMoney(option?.latestPrice ?? null),
  };
}

export function PurchaseForm({ ingredients, initialIngredientId, today }: PurchaseFormProps) {
  const router = useRouter();
  const [formError, setFormError] = useState<{ message: string } | null>(null);
  const initial = ingredients.find((i) => i.id === initialIngredientId) ?? ingredients[0];
  const makeDefaults = (): Values => ({
    // One key per form: a double click or a retried request records one purchase (ARCH §6.4).
    idempotencyKey: crypto.randomUUID(),
    ingredientId: initial?.id ?? "",
    ...pickOption(initial),
    newPackSize: "",
    newPackUnit: INPUT_UNITS[initial?.baseUnit ?? "G"][0],
    newPackLabel: "",
    saveAsOption: true,
    packs: "1",
    confirmPriceChange: false,
    purchasedOn: today,
    supplier: "",
    notes: "",
  });
  const [initialValues] = useState(makeDefaults);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    control,
    getValues,
    reset,
    formState: { errors, isSubmitting, isSubmitSuccessful, submitCount },
  } = useForm<Values, unknown, z.output<typeof recordPurchaseSchema>>({
    resolver: zodResolver(recordPurchaseSchema),
    // The error summary takes focus after a failed submit (ARCH §7.5), not the first field.
    shouldFocusError: false,
    defaultValues: initialValues,
  });
  useResetOnReturn(isSubmitSuccessful, () => {
    reset(makeDefaults());
    setFormError(null);
  });

  const values = useWatch({ control });
  const ingredient = ingredients.find((i) => i.id === values.ingredientId);
  const option = ingredient?.options.find((o) => o.id === values.purchaseOptionId);
  const isNew = values.purchaseOptionId === "new";
  const price = parseDecimal(values.pricePerPack ?? "", { maxDp: 2, positive: true });
  const priceChanged =
    option?.latestPrice != null && price !== null && !price.eq(option.latestPrice);

  const ingredientField = register("ingredientId", {
    onChange: (event: { target: { value: string } }) => {
      const next = ingredients.find((i) => i.id === event.target.value);
      const picked = pickOption(next);
      setValue("purchaseOptionId", picked.purchaseOptionId);
      setValue("pricePerPack", picked.pricePerPack);
      setValue("newPackUnit", INPUT_UNITS[next?.baseUnit ?? "G"][0]);
      setValue("confirmPriceChange", false);
    },
  });
  const optionField = register("purchaseOptionId", {
    onChange: (event: { target: { value: string } }) => {
      const next = ingredient?.options.find((o) => o.id === event.target.value);
      if (next?.latestPrice) setValue("pricePerPack", toInputMoney(next.latestPrice));
      setValue("confirmPriceChange", false);
    },
  });

  const onSubmit = handleSubmit(async () => {
    setFormError(null);
    if (priceChanged && !getValues("confirmPriceChange")) {
      setError(
        "confirmPriceChange",
        { message: "Tick the box to confirm the new price." },
        { shouldFocus: true },
      );
      throw new Error("PRICE_CHANGE_UNCONFIRMED");
    }
    const result = await recordPurchase(getValues());
    if (result.ok) {
      router.push(`/inventory/${result.data.ingredientId}?recorded=purchase`);
      return;
    }
    if (!applyFieldErrors(setError, result.fieldErrors, Object.keys(LABELS))) {
      setFormError({ message: result.message });
    }
    throw new Error(result.code);
  });

  if (!ingredient) {
    return <p>Add an ingredient first, then record its purchases here.</p>;
  }
  const units = INPUT_UNITS[ingredient.baseUnit] as readonly InputUnit[];

  return (
    <form
      noValidate
      method="post"
      onSubmit={(event) => {
        onSubmit(event).catch(() => {});
      }}
      className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start"
    >
      <div className="flex min-w-0 flex-col gap-5">
        <FormErrorSummary errors={summaryItems(errors, LABELS)} submitCount={submitCount} />
        <FormAlert error={formError} />
        <FormField id="ingredientId" label="Ingredient" error={errors.ingredientId?.message}>
          {(control) => (
            <NativeSelect {...control} {...ingredientField}>
              {ingredients.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>

        <FormField
          id="purchaseOptionId"
          label="Pack size"
          description="A saved pack size, or a new one."
          error={errors.purchaseOptionId?.message}
        >
          {(control) => (
            <NativeSelect {...control} {...optionField}>
              {ingredient.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {optionLabel(o, ingredient.baseUnit)}
                </option>
              ))}
              <option value="new">New pack size…</option>
            </NativeSelect>
          )}
        </FormField>

        {isNew && (
          <fieldset className="flex flex-col gap-4 rounded-xl border bg-card p-4">
            <legend className="px-1 font-heading text-lg">New pack size</legend>
            <FormField
              id="newPackSize"
              label="Size of one pack"
              error={errors.newPackSize?.message ?? errors.newPackUnit?.message}
            >
              {(control) => (
                <div className="flex gap-2">
                  <Input
                    {...control}
                    {...register("newPackSize")}
                    inputMode="decimal"
                    autoComplete="off"
                    className="min-w-0 flex-1 text-right tabular-nums"
                  />
                  <NativeSelect
                    id="newPackUnit"
                    aria-label="New pack size unit"
                    {...register("newPackUnit")}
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
              id="newPackLabel"
              label="Label"
              optional
              error={errors.newPackLabel?.message}
            >
              {(control) => <Input {...control} {...register("newPackLabel")} autoComplete="off" />}
            </FormField>
            <CheckboxField
              id="saveAsOption"
              label="Save as a pack size for next time"
              {...register("saveAsOption")}
            />
          </fieldset>
        )}

        <div className="grid gap-5 sm:grid-cols-2">
          <FormField id="packs" label="Number of packs" error={errors.packs?.message}>
            {(control) => (
              <Input
                {...control}
                {...register("packs")}
                inputMode="numeric"
                autoComplete="off"
                className="text-right tabular-nums"
              />
            )}
          </FormField>
          <FormField
            id="pricePerPack"
            label="Price per pack (Rs.)"
            description={
              option?.latestPrice ? `Latest: ${formatLKR(option.latestPrice)}` : undefined
            }
            error={errors.pricePerPack?.message}
          >
            {(control) => (
              <Input
                {...control}
                {...register("pricePerPack")}
                inputMode="decimal"
                autoComplete="off"
                className="text-right tabular-nums"
              />
            )}
          </FormField>
        </div>

        {priceChanged && option?.latestPrice && price && (
          <div className="rounded-xl border-2 border-warning bg-warning-bg p-4">
            <p className="flex items-start gap-2 font-semibold text-warning">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
              Price changed from {formatLKR(option.latestPrice)} to {formatLKR(price)}.
            </p>
            <CheckboxField
              id="confirmPriceChange"
              label="Yes, the price changed. Save it as this pack size's latest price."
              error={errors.confirmPriceChange?.message}
              {...register("confirmPriceChange")}
            />
          </div>
        )}

        <FormField id="purchasedOn" label="Purchase date" error={errors.purchasedOn?.message}>
          {(control) => (
            <Input
              {...control}
              {...register("purchasedOn")}
              type="date"
              max={today}
              className="max-w-52"
            />
          )}
        </FormField>
        <FormField id="supplier" label="Supplier" optional error={errors.supplier?.message}>
          {(control) => <Input {...control} {...register("supplier")} autoComplete="off" />}
        </FormField>
        <FormField id="notes" label="Notes" optional error={errors.notes?.message}>
          {(control) => <Textarea {...control} {...register("notes")} rows={2} />}
        </FormField>
        <div>
          <SubmitButton pending={isSubmitting || isSubmitSuccessful}>Save purchase</SubmitButton>
        </div>
      </div>

      <PurchasePreview
        ingredient={ingredient}
        packSize={
          isNew
            ? baseQtyFromInput(values.newPackSize ?? "", values.newPackUnit ?? "g")
            : (option?.packSize ?? null)
        }
        packs={values.packs ?? ""}
        price={price}
      />
    </form>
  );
}

function optionLabel(
  option: PurchaseFormIngredient["options"][number],
  baseUnit: PurchaseFormIngredient["baseUnit"],
) {
  const size = formatQty(option.packSize, baseUnit, { summary: true });
  const name = option.label ? `${option.label} · ${size}` : size;
  return option.latestPrice ? `${name} · ${formatLKR(option.latestPrice)}` : name;
}

/** Live preview only (ARCH §3.2): the server recomputes everything when the purchase is saved. */
function PurchasePreview({
  ingredient,
  packSize,
  packs,
  price,
}: {
  ingredient: PurchaseFormIngredient;
  packSize: string | null;
  packs: string;
  price: Decimal | null;
}) {
  const packCount = /^\d{1,5}$/.test(packs.trim()) ? +packs.trim() : 0;
  const ready = packSize !== null && price !== null && packCount >= 1 && packCount <= MAX_PACKS;
  const before = {
    stockQty: new Decimal(ingredient.stockQty),
    avgUnitCost: ingredient.avgUnitCost === null ? null : new Decimal(ingredient.avgUnitCost),
  };
  const totals = ready
    ? purchaseTotals({ packs: packCount, packSize: new Decimal(packSize), pricePerPack: price })
    : null;
  const after = totals ? applyIncoming(before, { qty: totals.qty, totalCost: totals.total }) : null;
  const unit = ingredient.baseUnit;
  return (
    <aside
      aria-labelledby="preview-heading"
      className="rounded-xl border bg-card p-5 xl:sticky xl:top-6"
    >
      <h2 id="preview-heading" className="text-xl">
        Preview
      </h2>
      <div aria-live="polite">
        {totals && after ? (
          <dl className="mt-3 flex flex-col gap-2">
            <PreviewRow label="Adds" value={formatQty(totals.qty, unit, { summary: true })} />
            <PreviewRow label="Total cost" value={formatLKR(totals.total)} strong />
            <PreviewRow
              label="Cost of this purchase"
              value={formatUnitCost(totals.unitCost, unit)}
            />
            <PreviewRow
              label="Stock"
              value={`${formatQty(before.stockQty, unit, { summary: true })} → ${formatQty(after.stockAfter, unit, { summary: true })}`}
            />
            <PreviewRow
              label="Average cost"
              value={`${before.avgUnitCost === null ? "none" : formatUnitCost(before.avgUnitCost, unit)} → ${formatUnitCost(after.avgUnitCostAfter, unit)}`}
            />
          </dl>
        ) : (
          <p className="mt-3 text-muted-foreground">
            Enter the pack size, packs and price to see the new stock and cost.
          </p>
        )}
      </div>
    </aside>
  );
}

function PreviewRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={strong ? "text-lg font-bold tabular-nums" : "tabular-nums"}>{value}</dd>
    </div>
  );
}
