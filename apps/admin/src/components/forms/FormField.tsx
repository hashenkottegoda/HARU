"use client";

import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";

/** Props to spread onto the control so its label, hint and error are announced together. */
export type FieldControlProps = {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
};

type FormFieldProps = {
  id: string;
  label: string;
  description?: ReactNode;
  /** Validation message (e.g. from the Zod schema or ActionResult.fieldErrors). */
  error?: string;
  optional?: boolean;
  children: (control: FieldControlProps) => ReactNode;
};

/**
 * Label + control + hint + error, wired for assistive technology (ARCHITECTURE §7.5):
 * the error is linked with aria-describedby and the control gets aria-invalid.
 *
 *   <FormField id="name" label="Name" error={errors.name?.message}>
 *     {(control) => <Input {...control} {...register("name")} />}
 *   </FormField>
 */
export function FormField({ id, label, description, error, optional, children }: FormFieldProps) {
  const descriptionId = description ? `${id}-description` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [descriptionId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id} className="max-w-full text-base wrap-anywhere">
        {label}
        {optional && <span className="font-normal text-muted-foreground"> (optional)</span>}
      </FieldLabel>
      {children({ id, "aria-describedby": describedBy, "aria-invalid": error ? true : undefined })}
      {description && <FieldDescription id={descriptionId}>{description}</FieldDescription>}
      {error && (
        <p id={errorId} className="flex items-start gap-1.5 text-sm font-semibold text-destructive">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
    </Field>
  );
}
