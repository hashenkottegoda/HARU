"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { NAV_ITEMS, isActivePath } from "./nav-items";

type NavListProps = {
  /** "full" shows labels; "rail" shows icons with tooltips (tablet). */
  variant?: "full" | "rail";
  /** Called after a link is chosen, e.g. to close the drawer. */
  onNavigate?: () => void;
};

export function NavList({ variant = "full", onNavigate }: NavListProps) {
  const pathname = usePathname();

  return (
    <ul className="flex flex-col gap-1">
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
        const active = isActivePath(pathname, href);
        const link = (
          <Link
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            aria-label={variant === "rail" ? label : undefined}
            className={cn(
              "flex min-h-11 items-center gap-3 rounded-lg px-3 font-semibold transition-colors hover:bg-muted",
              variant === "rail" && "size-12 justify-center px-0",
              active && "bg-accent text-primary-strong hover:bg-accent",
            )}
          >
            <Icon aria-hidden="true" className="size-5 shrink-0" />
            {variant === "full" && <span className="min-w-0 truncate">{label}</span>}
          </Link>
        );

        return (
          <li key={href}>
            {variant === "rail" ? (
              <Tooltip>
                <TooltipTrigger asChild>{link}</TooltipTrigger>
                <TooltipContent side="right">{label}</TooltipContent>
              </Tooltip>
            ) : (
              link
            )}
          </li>
        );
      })}
    </ul>
  );
}
