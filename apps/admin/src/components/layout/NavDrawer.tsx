"use client";

import { useState, type ReactNode } from "react";
import { Menu } from "lucide-react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { NavList } from "./NavList";

// Left drawer with the full navigation. Radix Dialog traps focus and closes on Escape.
export function NavDrawer({
  triggerLabel = "Open menu",
  footer,
}: {
  triggerLabel?: string;
  /** Shown below the links, e.g. the account menu. */
  footer?: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={triggerLabel}>
          <Menu aria-hidden="true" />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-72 max-w-[85vw] gap-2">
        <SheetHeader className="flex-row items-center gap-3 pr-14">
          <BrandLogo variant="mark" size="sm" decorative />
          <div className="min-w-0">
            <SheetTitle className="font-heading text-lg">HARU Cookies</SheetTitle>
            <SheetDescription>Main menu</SheetDescription>
          </div>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 pb-4">
          <nav aria-label="Main">
            <NavList onNavigate={() => setOpen(false)} />
          </nav>
          {footer && <div className="mt-auto">{footer}</div>}
        </div>
      </SheetContent>
    </Sheet>
  );
}
