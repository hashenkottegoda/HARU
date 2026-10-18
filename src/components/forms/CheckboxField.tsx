import type { ComponentProps, ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { cn } from "cn";

type CheckboxFieldProps = Omit<ComponentProps<"input">, "type" | "id"> & {
  id: string;
  label: ReactNode;
  description?: ReactNode;
  error?: string;
};

/**
 * A native checkbox with its label as one 44 px touch target (ARCHITECTURE §7.4–7.5). The error
 * is linked with aria-describedby, like FormField.
 */
export function CheckboxField({
  id,
  label,
  description,
  error,
  className,
  ...props
}: CheckboxFieldProps) {
  const descriptionId = description ? `${id}-description` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [descriptionId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5">
        <input
          id={id}
          type="checkbox"
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          className="mt-0.5 size-5 shrink-0 accent-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
          {...props}
        />
        <span className="min-w-0 font-semibold wrap-anywhere">{label}</span>
      </label>
      {description && (
        <p id={descriptionId} className="pl-8 text-sm text-muted-foreground">
          {description}
        </p>
      )}
      {error && (
        <p
          id={errorId}
          className="flex items-start gap-1.5 pl-8 text-sm font-semibold text-destructive"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}
