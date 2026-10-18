import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";

/** "‹ Inventory": the way back up from a detail or form page. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="mb-2 inline-flex min-h-11 max-w-full items-center gap-1 font-semibold text-primary-strong underline-offset-4 hover:underline"
    >
      <ChevronLeft aria-hidden="true" className="size-5 shrink-0" />
      {/* Ingredient names can be long and unbroken (QA: 100 characters overflowed at 360 px). */}
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </Link>
  );
}
