"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, useWatch, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Trash2 } from "lucide-react";
import { FormAlert } from "@/components/forms/FormAlert";
import { FormErrorSummary, type FormErrorItem } from "@/components/forms/FormErrorSummary";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { applyFieldErrors, summaryItems } from "@/components/forms/server-errors";
import { useResetOnReturn } from "@/components/forms/use-reset-on-return";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { formatLKR } from "@haru/domain/money";
import { createBakingDraft, updateBakingDraft } from "../actions";
import type { EditorVersion, SessionEditorData } from "../queries";
import { MAX_ITEMS, createDraftSchema, updateDraftSchema } from "../schemas";
import { SessionPreview } from "./SessionPreview";

type Item = {
  recipeVersionId: string;
  cookieWeightG: string;
  cookiesProduced: string;
  wasteCount: string;
};

/** The fields of both schemas; the one for the mode validates them. */
type Values = {
  idempotencyKey: string;
  sessionId: string;
  lockVersion: number;
  bakedOn: string;
  ovenHours: string;
  ovenMinutes: string;
  ovenTemperatureC: string;
  preheatMinutes: string;
  notes: string;
  items: Item[];
};

export type SessionEditorDefaults = Omit<Values, "idempotencyKey" | "sessionId" | "lockVersion">;

const SESSION_LABELS = {
  bakedOn: "Baking date",
  ovenHours: "Oven hours",
  ovenMinutes: "Oven minutes",
};
const DETAIL_LABELS = {
  ovenTemperatureC: "Oven temperature",
  preheatMinutes: "Preheating",
  notes: "Notes",
};
const ITEM_FIELDS = ["recipeVersionId", "cookieWeightG", "cookiesProduced", "wasteCount"] as const;
const ITEM_LABEL: Record<(typeof ITEM_FIELDS)[number], string> = {
  recipeVersionId: "cookie type",
  cookieWeightG: "weight per cookie",
  cookiesProduced: "cookies produced",
  wasteCount: "waste",
};
const FIELDS = ["items", ...Object.keys(SESSION_LABELS), ...Object.keys(DETAIL_LABELS)];

// Each schema validates exactly the fields its action takes; z.object drops the others.
const RESOLVERS = {
  create: zodResolver(createDraftSchema) as unknown as Resolver<Values>,
  edit: zodResolver(updateDraftSchema) as unknown as Resolver<Values>,
};

const EMPTY_ITEM: Item = {
  recipeVersionId: "",
  cookieWeightG: "",
  cookiesProduced: "",
  wasteCount: "0",
};

const versionLabel = (version: EditorVersion) =>
  `${version.recipeName} · v${version.versionNumber}${version.isCurrent ? " (current)" : ""}`;

type SessionEditorProps = SessionEditorData &
  (
    | { mode: "create"; defaultValues: SessionEditorDefaults }
    | {
        mode: "edit";
        sessionId: string;
        /** The draft's version when the editor was opened; a newer save meanwhile is refused. */
        lockVersion: number;
        defaultValues: SessionEditorDefaults;
      }
  );

/** Records a draft baking session: details, cookie types and a live estimate (§4.9, §4.10). */
export function SessionEditor(props: SessionEditorProps) {
  const { versions, stock, ovenRate, mode } = props;
  const router = useRouter();
  const [formError, setFormError] = useState<{ message: string } | null>(null);
  const byId = new Map(versions.map((version) => [version.id, version]));
  const makeDefaults = (): Values => ({
    // One key per opened form: a double click records one session (ARCH §6.4).
    idempotencyKey: crypto.randomUUID(),
    sessionId: props.mode === "edit" ? props.sessionId : "",
    lockVersion: props.mode === "edit" ? props.lockVersion : 0,
    ...props.defaultValues,
  });
  const [initialValues] = useState(makeDefaults);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    getValues,
    clearErrors,
    control,
    reset,
    formState: { errors, isSubmitting, isSubmitSuccessful, submitCount },
  } = useForm<Values>({
    resolver: RESOLVERS[mode],
    defaultValues: initialValues,
    // The error summary takes focus after a failed submit (ARCH §7.5), not the first field.
    shouldFocusError: false,
  });
  const { fields, append, remove } = useFieldArray({ control, name: "items" });
  useResetOnReturn(isSubmitSuccessful, () => {
    reset(makeDefaults());
    setFormError(null);
  });

  const items = useWatch({ control, name: "items" });
  const ovenHours = useWatch({ control, name: "ovenHours" });
  const ovenMinutes = useWatch({ control, name: "ovenMinutes" });

  const itemName = (index: number) => {
    const version = byId.get(items[index]?.recipeVersionId ?? "");
    return version ? `${version.recipeName} v${version.versionNumber}` : `Cookie type ${index + 1}`;
  };

  const summary: FormErrorItem[] = [
    ...summaryItems(errors, SESSION_LABELS),
    ...(errors.items?.message
      ? [{ fieldId: "add-item", label: "Cookie types", message: errors.items.message }]
      : []),
    ...(errors.items?.root?.message
      ? [{ fieldId: "add-item", label: "Cookie types", message: errors.items.root.message }]
      : []),
    ...fields.flatMap((_, index) =>
      ITEM_FIELDS.flatMap((key) => {
        const message = errors.items?.[index]?.[key]?.message;
        return message
          ? [
              {
                fieldId: `items.${index}.${key}`,
                label: `${itemName(index)} ${ITEM_LABEL[key]}`,
                message,
              },
            ]
          : [];
      }),
    ),
    ...summaryItems(errors, DETAIL_LABELS),
  ];

  const onSubmit = handleSubmit(async () => {
    setFormError(null);
    // The raw form values go to the server, which validates and recomputes everything (ARCH §9).
    const values = getValues();
    const result =
      mode === "create" ? await createBakingDraft(values) : await updateBakingDraft(values);
    if (result.ok) {
      router.push(`/baking/${result.data.sessionId}`);
      return;
    }
    const known = [
      ...FIELDS,
      ...fields.flatMap((_, index) => ITEM_FIELDS.map((key) => `items.${index}.${key}`)),
    ];
    if (!applyFieldErrors(setError, result.fieldErrors, known)) {
      setFormError({ message: result.message });
    }
    throw new Error(result.code);
  });

  /** A newly chosen cookie type starts from its recipe's standard weight and yield. */
  function chooseVersion(index: number, versionId: string) {
    const version = byId.get(versionId);
    const item = getValues(`items.${index}`);
    if (!version || !item) return;
    if (!item.cookieWeightG.trim()) {
      setValue(`items.${index}.cookieWeightG`, version.standardCookieWeightG);
    }
    if (!item.cookiesProduced.trim()) {
      setValue(`items.${index}.cookiesProduced`, String(version.expectedYield));
    }
  }

  return (
    <form
      noValidate
      method="post"
      onSubmit={(event) => {
        onSubmit(event).catch(() => {});
      }}
      className="flex max-w-6xl flex-col gap-6"
    >
      <FormErrorSummary errors={summary} submitCount={submitCount} />
      <FormAlert error={formError} />

      <fieldset className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 rounded-xl border p-4 sm:grid-cols-3">
        <legend className="px-1 text-lg font-semibold">Session</legend>
        <FormField id="bakedOn" label="Baking date" error={errors.bakedOn?.message}>
          {(control) => <Input {...control} {...register("bakedOn")} type="date" />}
        </FormField>
        <FormField id="ovenHours" label="Oven time: hours" error={errors.ovenHours?.message}>
          {(control) => (
            <Input
              {...control}
              {...register("ovenHours")}
              inputMode="numeric"
              autoComplete="off"
              className="max-w-28 text-right tabular-nums"
            />
          )}
        </FormField>
        <FormField
          id="ovenMinutes"
          label="Oven time: minutes"
          description="Total time the oven ran, 0–59 minutes past the hours."
          error={errors.ovenMinutes?.message}
        >
          {(control) => (
            <Input
              {...control}
              {...register("ovenMinutes")}
              inputMode="numeric"
              autoComplete="off"
              className="max-w-28 text-right tabular-nums"
            />
          )}
        </FormField>
        <p className="text-muted-foreground sm:col-span-3">
          Oven rate for this session:{" "}
          <strong className="tabular-nums">{formatLKR(ovenRate)}</strong> per hour
          {mode === "edit"
            ? ", as when the draft was created."
            : ", from settings. The draft keeps it."}
        </p>
      </fieldset>

      <fieldset className="flex min-w-0 flex-col gap-4 rounded-xl border p-4">
        <legend className="px-1 text-lg font-semibold">Cookie types</legend>
        <ol className="flex flex-col gap-4">
          {fields.map((field, index) => {
            const itemErrors = errors.items?.[index];
            const current = items[index]?.recipeVersionId ?? "";
            // Archived versions stay only where a draft already uses them.
            const choices = versions.filter(
              (version) => !version.archived || version.id === field.recipeVersionId,
            );
            const name = itemName(index);
            return (
              <li key={field.id} className="flex min-w-0 flex-col gap-3 rounded-lg bg-muted/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold wrap-anywhere">{name}</p>
                  {fields.length > 1 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Remove ${name}`}
                      onClick={() => {
                        remove(index);
                        // The button is gone; keep keyboard focus in the list.
                        document.getElementById("add-item")?.focus();
                      }}
                    >
                      <Trash2 aria-hidden="true" />
                      Remove
                    </Button>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
                  <FormField
                    id={`items.${index}.recipeVersionId`}
                    label="Cookie type and version"
                    error={itemErrors?.recipeVersionId?.message}
                  >
                    {(control) => (
                      <NativeSelect
                        {...control}
                        {...register(`items.${index}.recipeVersionId`, {
                          onChange: (event: { target: { value: string } }) =>
                            chooseVersion(index, event.target.value),
                        })}
                      >
                        <option value="">Choose a cookie type</option>
                        {choices.map((version) => (
                          <option key={version.id} value={version.id}>
                            {versionLabel(version)}
                            {version.archived ? " (archived)" : ""}
                          </option>
                        ))}
                      </NativeSelect>
                    )}
                  </FormField>
                  <FormField
                    id={`items.${index}.cookieWeightG`}
                    label="Raw weight per cookie (g)"
                    description={
                      byId.get(current) && `Standard: ${byId.get(current)?.standardCookieWeightG} g`
                    }
                    error={itemErrors?.cookieWeightG?.message}
                  >
                    {(control) => (
                      <Input
                        {...control}
                        {...register(`items.${index}.cookieWeightG`)}
                        inputMode="decimal"
                        autoComplete="off"
                        className="text-right tabular-nums"
                      />
                    )}
                  </FormField>
                  <FormField
                    id={`items.${index}.cookiesProduced`}
                    label="Cookies produced"
                    error={itemErrors?.cookiesProduced?.message}
                  >
                    {(control) => (
                      <Input
                        {...control}
                        {...register(`items.${index}.cookiesProduced`)}
                        inputMode="numeric"
                        autoComplete="off"
                        className="text-right tabular-nums"
                      />
                    )}
                  </FormField>
                  <FormField
                    id={`items.${index}.wasteCount`}
                    label="Of these, wasted"
                    error={itemErrors?.wasteCount?.message}
                  >
                    {(control) => (
                      <Input
                        {...control}
                        {...register(`items.${index}.wasteCount`)}
                        inputMode="numeric"
                        autoComplete="off"
                        className="text-right tabular-nums"
                      />
                    )}
                  </FormField>
                </div>
              </li>
            );
          })}
        </ol>
        {fields.length < MAX_ITEMS && (
          <div>
            <Button
              id="add-item"
              type="button"
              variant="outline"
              onClick={() => {
                append({ ...EMPTY_ITEM }, { focusName: `items.${fields.length}.recipeVersionId` });
                clearErrors("items");
              }}
            >
              <Plus aria-hidden="true" />
              Add a cookie type
            </Button>
          </div>
        )}
      </fieldset>

      <section aria-labelledby="estimate-heading" className="flex min-w-0 flex-col gap-4">
        <h2 id="estimate-heading" className="text-2xl">
          Estimate
        </h2>
        <SessionPreview
          versions={versions}
          stock={stock}
          ovenRate={ovenRate}
          ovenHours={ovenHours}
          ovenMinutes={ovenMinutes}
          items={items}
        />
      </section>

      <fieldset className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 rounded-xl border p-4 sm:grid-cols-2">
        <legend className="px-1 text-lg font-semibold">Details</legend>
        <FormField
          id="ovenTemperatureC"
          label="Oven temperature (°C)"
          optional
          error={errors.ovenTemperatureC?.message}
        >
          {(control) => (
            <Input
              {...control}
              {...register("ovenTemperatureC")}
              inputMode="numeric"
              autoComplete="off"
              className="max-w-28 text-right tabular-nums"
            />
          )}
        </FormField>
        <FormField
          id="preheatMinutes"
          label="Preheating (minutes)"
          optional
          error={errors.preheatMinutes?.message}
        >
          {(control) => (
            <Input
              {...control}
              {...register("preheatMinutes")}
              inputMode="numeric"
              autoComplete="off"
              className="max-w-28 text-right tabular-nums"
            />
          )}
        </FormField>
        <div className="sm:col-span-2">
          <FormField id="notes" label="Notes" optional error={errors.notes?.message}>
            {(control) => <Textarea {...control} {...register("notes")} rows={3} />}
          </FormField>
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={isSubmitting}>Save draft</SubmitButton>
      </div>
      <p className="text-sm text-muted-foreground">
        Saving a draft never changes stock. Stock is deducted only when the session is confirmed.
      </p>
    </form>
  );
}
