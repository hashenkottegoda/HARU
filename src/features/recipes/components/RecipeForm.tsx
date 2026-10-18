"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, useWatch, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CircleAlert, Plus, Trash2, TriangleAlert } from "lucide-react";
import { FormAlert } from "@/components/forms/FormAlert";
import { FormErrorSummary, type FormErrorItem } from "@/components/forms/FormErrorSummary";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { applyFieldErrors, summaryItems } from "@/components/forms/server-errors";
import { useResetOnReturn } from "@/components/forms/use-reset-on-return";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { INPUT_UNITS, INPUT_UNIT_LABEL, UNIT_SYMBOL, formatQty, type InputUnit } from "@/lib/units";
import { createCookieType, saveRecipeVersion } from "../actions";
import { suggestedYield } from "../recipe.calc";
import { MAX_LINES, createCookieTypeSchema, saveRecipeVersionSchema } from "../schemas";
import { LineCost, RecipeCostPanel, liveEstimate, type EditorIngredient } from "./RecipeCostPanel";

export type { EditorIngredient };

type Line = { ingredientId: string; qty: string; unit: InputUnit; note: string };

/** The fields of both schemas; the one for the mode validates them. */
type Values = {
  idempotencyKey: string;
  name: string;
  description: string;
  recipeId: string;
  baseVersionId: string;
  lines: Line[];
  standardCookieWeightG: string;
  expectedYield: string;
  measuredDoughG: string;
  notes: string;
};

export type RecipeFormDefaults = Pick<
  Values,
  "lines" | "standardCookieWeightG" | "expectedYield" | "measuredDoughG" | "notes"
>;

type RecipeFormProps = {
  /** Active ingredients, plus any archived ones the base version still uses. */
  ingredients: EditorIngredient[];
} & (
  | { mode: "create" }
  | {
      mode: "version";
      recipeId: string;
      /** The version the form was opened on; a newer save meanwhile is refused (D-38). */
      baseVersionId: string;
      defaultValues: RecipeFormDefaults;
    }
);

const TYPE_LABELS = { name: "Name", description: "Description" };
const VERSION_LABELS = {
  standardCookieWeightG: "Cookie weight",
  expectedYield: "Expected yield",
  measuredDoughG: "Measured dough weight",
  notes: "Recipe notes",
};
const FIELDS = ["lines", ...Object.keys(TYPE_LABELS), ...Object.keys(VERSION_LABELS)];
const LINE_FIELDS = ["ingredientId", "qty", "unit", "note"] as const;
const LINE_LABEL: Record<(typeof LINE_FIELDS)[number], string> = {
  ingredientId: "ingredient",
  qty: "quantity",
  unit: "unit",
  note: "note",
};

const EMPTY: RecipeFormDefaults = {
  lines: [],
  standardCookieWeightG: "",
  expectedYield: "",
  measuredDoughG: "",
  notes: "",
};

// Each schema validates exactly the fields its action takes; z.object drops the others.
const RESOLVERS = {
  create: zodResolver(createCookieTypeSchema) as unknown as Resolver<Values>,
  version: zodResolver(saveRecipeVersionSchema) as unknown as Resolver<Values>,
};

export function RecipeForm(props: RecipeFormProps) {
  const { ingredients, mode } = props;
  const router = useRouter();
  const [formError, setFormError] = useState<{ message: string } | null>(null);
  const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  const makeDefaults = (): Values => ({
    // One key per opened form: a double click saves one version (ARCH §6.4, D-38).
    idempotencyKey: crypto.randomUUID(),
    name: "",
    description: "",
    recipeId: props.mode === "version" ? props.recipeId : "",
    baseVersionId: props.mode === "version" ? props.baseVersionId : "",
    ...(props.mode === "version" ? props.defaultValues : EMPTY),
  });
  const [initialValues] = useState(makeDefaults);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    clearErrors,
    control,
    getValues,
    reset,
    getFieldState,
    formState: { errors, isSubmitting, isSubmitSuccessful, submitCount },
  } = useForm<Values>({
    resolver: RESOLVERS[mode],
    defaultValues: initialValues,
    // The error summary takes focus after a failed submit (ARCH §7.5), not the first field.
    shouldFocusError: false,
  });
  const { fields, append, remove } = useFieldArray({ control, name: "lines" });
  useResetOnReturn(isSubmitSuccessful, () => {
    reset(makeDefaults());
    setFormError(null);
  });

  const lines = useWatch({ control, name: "lines" });
  const measured = useWatch({ control, name: "measuredDoughG" });
  const weight = useWatch({ control, name: "standardCookieWeightG" });
  const expectedYield = useWatch({ control, name: "expectedYield" });
  const live = liveEstimate({
    lines,
    byId,
    measuredDoughG: measured,
    standardCookieWeightG: weight,
  });
  const suggested =
    live.standardCookieWeightG && live.baseDoughG.gt(0)
      ? suggestedYield({
          baseDoughG: live.baseDoughG,
          standardCookieWeightG: live.standardCookieWeightG,
        })
      : null;

  // A new cookie type's yield follows the suggestion until the admin types their own (§4.7).
  const prefillYield = useEffectEvent((value: number | null) => {
    if (mode === "create" && value !== null && !getFieldState("expectedYield").isDirty) {
      setValue("expectedYield", String(value));
    }
  });
  useEffect(() => {
    prefillYield(suggested);
  }, [suggested]);

  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const used = new Set(lines.map((line) => line.ingredientId));
  const choices = ingredients.filter(
    (ingredient) =>
      !ingredient.archived &&
      !used.has(ingredient.id) &&
      ingredient.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const [picked, setPicked] = useState("");
  const pickedId = choices.some((choice) => choice.id === picked) ? picked : (choices[0]?.id ?? "");

  function addLine() {
    const ingredient = byId.get(pickedId);
    if (!ingredient) return;
    append(
      { ingredientId: ingredient.id, qty: "", unit: INPUT_UNITS[ingredient.baseUnit][0], note: "" },
      { focusName: `lines.${fields.length}.qty` },
    );
    clearErrors("lines");
    setSearch("");
  }

  // Validation messages for the summary, in the order the fields appear.
  const summary: FormErrorItem[] = [
    ...summaryItems(errors, TYPE_LABELS),
    ...(errors.lines?.message
      ? [{ fieldId: "add-ingredient", label: "Ingredients", message: errors.lines.message }]
      : []),
    ...fields.flatMap((field, index) => {
      const name = byId.get(field.ingredientId)?.name ?? "Ingredient";
      return LINE_FIELDS.flatMap((key) => {
        const message = errors.lines?.[index]?.[key]?.message;
        return message
          ? [
              {
                fieldId: `lines.${index}.${key === "ingredientId" ? "qty" : key}`,
                label: `${name} ${LINE_LABEL[key]}`,
                message,
              },
            ]
          : [];
      });
    }),
    ...summaryItems(errors, VERSION_LABELS),
  ];

  const onSubmit = handleSubmit(async () => {
    setFormError(null);
    // The raw form values go to the server, which validates and recomputes everything (ARCH §9).
    const values = getValues();
    const result =
      mode === "create" ? await createCookieType(values) : await saveRecipeVersion(values);
    if (result.ok) {
      router.push(`/recipes/${result.data.recipeId}?saved=${result.data.versionNumber}`);
      return;
    }
    const known = [
      ...FIELDS,
      ...fields.flatMap((_, index) => LINE_FIELDS.map((key) => `lines.${index}.${key}`)),
    ];
    if (!applyFieldErrors(setError, result.fieldErrors, known)) {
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
      className="grid max-w-6xl gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start"
    >
      <div className="flex min-w-0 flex-col gap-6">
        <FormErrorSummary errors={summary} submitCount={submitCount} />
        <FormAlert error={formError} />
        {mode === "create" && (
          <>
            <FormField id="name" label="Name" error={errors.name?.message}>
              {(control) => <Input {...control} {...register("name")} autoComplete="off" />}
            </FormField>
            <FormField
              id="description"
              label="Description"
              optional
              error={errors.description?.message}
            >
              {(control) => <Textarea {...control} {...register("description")} rows={2} />}
            </FormField>
          </>
        )}

        <fieldset className="flex min-w-0 flex-col gap-4 rounded-xl border p-4">
          <legend className="px-1 text-lg font-semibold">Ingredients</legend>
          {fields.length === 0 ? (
            <p className="text-muted-foreground">No ingredients yet. Add the first one below.</p>
          ) : (
            <ol className="flex flex-col gap-4">
              {fields.map((field, index) => {
                const ingredient = byId.get(field.ingredientId);
                const name = ingredient?.name ?? "Unknown ingredient";
                const lineErrors = errors.lines?.[index];
                // A problem with the ingredient itself is shown on the line and announced with
                // its quantity field, which the error summary links to.
                const ingredientMessage =
                  lineErrors?.ingredientId?.message ??
                  (ingredient?.archived
                    ? `${name} is archived. Remove it or restore the ingredient first.`
                    : undefined);
                const ingredientMessageId = `lines.${index}.ingredientId-error`;
                return (
                  <li
                    key={field.id}
                    className="flex min-w-0 flex-col gap-3 rounded-lg bg-muted/40 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold wrap-anywhere">
                        {name}
                        {ingredient && ingredient.baseUnit !== "G" && (
                          <span className="font-normal text-muted-foreground">
                            {" "}
                            · {ingredient.gramsPerUnit} g per{" "}
                            {ingredient.baseUnit === "PIECE" ? "piece" : "ml"}
                          </span>
                        )}
                      </p>
                      <span className="ml-auto">
                        <LineCost
                          lineCost={live.lines[index]?.lineCost ?? null}
                          priced={Boolean(ingredient?.unitCost)}
                        />
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Remove ${name}`}
                        onClick={() => {
                          remove(index);
                          // The button is gone; keep keyboard focus in the ingredient list.
                          searchRef.current?.focus();
                        }}
                      >
                        <Trash2 aria-hidden="true" />
                        Remove
                      </Button>
                    </div>
                    {ingredientMessage && (
                      <p
                        id={ingredientMessageId}
                        className="flex items-start gap-1.5 text-sm font-semibold wrap-anywhere text-destructive"
                      >
                        <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                        {ingredientMessage}
                      </p>
                    )}
                    <div className="grid gap-3 sm:grid-cols-[10rem_8rem_minmax(0,1fr)]">
                      <FormField
                        id={`lines.${index}.qty`}
                        label={`Quantity of ${name}`}
                        error={lineErrors?.qty?.message}
                      >
                        {(control) => (
                          <Input
                            {...control}
                            {...(ingredientMessage && {
                              "aria-describedby": [ingredientMessageId, control["aria-describedby"]]
                                .filter(Boolean)
                                .join(" "),
                              "aria-invalid": true,
                            })}
                            {...register(`lines.${index}.qty`)}
                            inputMode="decimal"
                            autoComplete="off"
                            className="text-right tabular-nums"
                          />
                        )}
                      </FormField>
                      <FormField
                        id={`lines.${index}.unit`}
                        label={`Unit for ${name}`}
                        error={lineErrors?.unit?.message}
                      >
                        {(control) => (
                          <NativeSelect {...control} {...register(`lines.${index}.unit`)}>
                            {(ingredient ? INPUT_UNITS[ingredient.baseUnit] : [field.unit]).map(
                              (unit) => (
                                <option key={unit} value={unit}>
                                  {INPUT_UNIT_LABEL[unit]}
                                </option>
                              ),
                            )}
                          </NativeSelect>
                        )}
                      </FormField>
                      <FormField
                        id={`lines.${index}.note`}
                        label={`Note for ${name}`}
                        optional
                        error={lineErrors?.note?.message}
                      >
                        {(control) => (
                          <Input
                            {...control}
                            {...register(`lines.${index}.note`)}
                            autoComplete="off"
                          />
                        )}
                      </FormField>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          {fields.length < MAX_LINES && (
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
              <div className="flex min-w-0 flex-col gap-2">
                <Label htmlFor="ingredient-search">Search ingredients</Label>
                <Input
                  ref={searchRef}
                  id="ingredient-search"
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      addLine();
                    }
                  }}
                  autoComplete="off"
                />
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <Label htmlFor="add-ingredient">Ingredient to add</Label>
                <NativeSelect
                  id="add-ingredient"
                  value={pickedId}
                  onChange={(event) => setPicked(event.target.value)}
                  disabled={choices.length === 0}
                  aria-describedby={errors.lines?.message ? "lines-error" : undefined}
                  aria-invalid={errors.lines?.message ? true : undefined}
                >
                  {choices.length === 0 ? (
                    <option value="">No matching ingredients</option>
                  ) : (
                    choices.map((choice) => (
                      <option key={choice.id} value={choice.id}>
                        {choice.name} ({UNIT_SYMBOL[choice.baseUnit]})
                      </option>
                    ))
                  )}
                </NativeSelect>
              </div>
              <Button type="button" variant="secondary" onClick={addLine} disabled={!pickedId}>
                <Plus aria-hidden="true" />
                Add
              </Button>
            </div>
          )}
          {errors.lines?.message && (
            <p
              id="lines-error"
              className="flex items-start gap-1.5 text-sm font-semibold text-destructive"
            >
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {errors.lines.message}
            </p>
          )}
        </fieldset>

        <div className="grid gap-5 sm:grid-cols-2">
          <FormField
            id="standardCookieWeightG"
            label="Cookie weight (g of raw dough)"
            error={errors.standardCookieWeightG?.message}
          >
            {(control) => (
              <Input
                {...control}
                {...register("standardCookieWeightG")}
                inputMode="decimal"
                autoComplete="off"
                className="max-w-40 text-right tabular-nums"
              />
            )}
          </FormField>
          <FormField
            id="expectedYield"
            label="Expected yield (cookies)"
            description={
              suggested !== null &&
              String(suggested) !== expectedYield && (
                <span className="inline-flex flex-wrap items-center gap-2">
                  Suggested from the dough weight: {suggested}.
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto px-0"
                    onClick={() =>
                      setValue("expectedYield", String(suggested), {
                        shouldDirty: true,
                        shouldValidate: submitCount > 0,
                      })
                    }
                  >
                    Use {suggested}
                  </Button>
                </span>
              )
            }
            error={errors.expectedYield?.message}
          >
            {(control) => (
              <Input
                {...control}
                {...register("expectedYield")}
                inputMode="numeric"
                autoComplete="off"
                className="max-w-40 text-right tabular-nums"
              />
            )}
          </FormField>
        </div>
        <FormField
          id="measuredDoughG"
          label="Measured dough weight (g)"
          optional
          description={
            <>
              Skip it to use the estimate: {formatQty(live.estimatedDoughG, "G")} from the
              ingredients.
              {live.estimatedDoughG.isZero() && lines.length > 0 && (
                <span className="mt-1 flex items-start gap-1.5 font-semibold text-warning">
                  <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  Enter quantities, or weigh the dough.
                </span>
              )}
            </>
          }
          error={errors.measuredDoughG?.message}
        >
          {(control) => (
            <Input
              {...control}
              {...register("measuredDoughG")}
              inputMode="decimal"
              autoComplete="off"
              className="max-w-40 text-right tabular-nums"
            />
          )}
        </FormField>
        <FormField id="notes" label="Recipe notes" optional error={errors.notes?.message}>
          {(control) => <Textarea {...control} {...register("notes")} rows={3} />}
        </FormField>
      </div>
      {/* Beside the form from 1024 px; on smaller screens between the fields and Save. */}
      <aside className="lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <RecipeCostPanel estimate={live} />
      </aside>
      <div>
        <SubmitButton pending={isSubmitting || isSubmitSuccessful}>
          {mode === "create" ? "Create cookie type" : "Save as new version"}
        </SubmitButton>
      </div>
    </form>
  );
}
