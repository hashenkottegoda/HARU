"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { CircleCheck, LoaderCircle, TriangleAlert } from "lucide-react";
import { FormAlert } from "@/components/forms/FormAlert";
import { Button } from "@/components/ui/button";
import { Decimal } from "@haru/domain/decimal";
import { formatLKR } from "@haru/domain/money";
import { formatQty } from "@/lib/units";
import { confirmBakingSession } from "../actions";
import type { ConfirmPreview } from "../queries";

/**
 * Confirming takes stock (§6.2), so it shows what will be deducted first and asks once more, on
 * the page (no browser dialog). If stock ran short meanwhile, every shortage is listed.
 */
export function ConfirmSessionPanel({
  sessionId,
  lockVersion,
  preview,
}: {
  sessionId: string;
  lockVersion: number;
  preview: ConfirmPreview;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<{ message: string } | null>(null);
  const [shortages, setShortages] = useState<string[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    (open ? heading.current : trigger.current)?.focus();
  }, [open]);
  const toggle = (next: boolean) => {
    moved.current = true;
    setOpen(next);
    setError(null);
    setShortages([]);
  };
  const short = preview.deductions.filter((d) => d.short);

  if (!open) {
    return (
      <Button ref={trigger} type="button" onClick={() => toggle(true)}>
        <CircleCheck aria-hidden="true" />
        Confirm session
      </Button>
    );
  }
  return (
    <section
      aria-labelledby="confirm-heading"
      className="flex w-full flex-col gap-4 rounded-xl border-2 border-primary bg-card p-4"
    >
      <h2 id="confirm-heading" ref={heading} tabIndex={-1} className="text-xl">
        Confirm this session?
      </h2>
      <p>
        Confirming deducts these ingredients from stock now and saves the actual costs. It
        can&apos;t be edited afterwards; a mistake is corrected by reversing it.
      </p>
      <div>
        <table className="w-full text-left text-sm sm:text-base">
          <caption className="sr-only">Stock to deduct</caption>
          <thead>
            <tr className="border-b">
              <th scope="col" className="py-2 pr-3">
                Ingredient
              </th>
              <th scope="col" className="py-2 pr-3 text-right">
                Deduct
              </th>
              <th scope="col" className="py-2 pr-3 text-right">
                In stock
              </th>
              <th scope="col" className="py-2 text-right">
                After
              </th>
            </tr>
          </thead>
          <tbody>
            {preview.deductions.map((d) => (
              <tr key={d.ingredientId} className="border-b last:border-0">
                <th scope="row" className="py-2 pr-3 font-semibold wrap-anywhere">
                  {d.name}
                  {d.short && (
                    <span className="ml-2 inline-flex items-center gap-1 text-sm text-warning">
                      <TriangleAlert aria-hidden="true" className="size-4" />
                      {d.avgUnitCost === null ? "no cost yet" : "short"}
                    </span>
                  )}
                </th>
                <td className="py-2 pr-3 text-right tabular-nums">
                  {formatQty(d.qty, d.baseUnit)}
                </td>
                <td className="py-2 pr-3 text-right tabular-nums">
                  {formatQty(d.stockQty, d.baseUnit)}
                </td>
                <td className="py-2 text-right tabular-nums">
                  {d.short ? "—" : formatQty(new Decimal(d.stockQty).minus(d.qty), d.baseUnit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <dt className="text-sm text-muted-foreground">Ingredients at today&apos;s cost</dt>
          <dd className="font-bold tabular-nums">{formatLKR(preview.ingredientCost)}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted-foreground">Oven</dt>
          <dd className="font-bold tabular-nums">{formatLKR(preview.ovenCost)}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted-foreground">Total</dt>
          <dd className="font-bold tabular-nums">{formatLKR(preview.totalCost)}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted-foreground">Per cookie</dt>
          <dd className="font-bold tabular-nums">{formatLKR(preview.costPerCookie)}</dd>
        </div>
      </dl>
      {short.length > 0 && (
        <p className="flex items-start gap-2 rounded-lg bg-warning-bg px-4 py-3 font-semibold text-warning">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          Not enough stock for {short.length === 1 ? "1 ingredient" : `${short.length} ingredients`}
          . Record purchases or adjustments first.
        </p>
      )}
      <FormAlert error={error} />
      {shortages.length > 0 && (
        <ul className="list-disc pl-6 text-destructive">
          {shortages.map((line) => (
            <li key={line} className="wrap-anywhere">
              {line}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={pending}
          aria-busy={pending || undefined}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              setShortages([]);
              const result = await confirmBakingSession({ sessionId, lockVersion });
              if (!result.ok) {
                setError({ message: result.message });
                setShortages(result.fieldErrors?.shortages ?? []);
              }
            })
          }
        >
          {pending ? (
            <LoaderCircle aria-hidden="true" className="animate-spin" />
          ) : (
            <CircleCheck aria-hidden="true" />
          )}
          Yes, confirm and deduct stock
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => toggle(false)}>
          Not yet
        </Button>
      </div>
    </section>
  );
}
