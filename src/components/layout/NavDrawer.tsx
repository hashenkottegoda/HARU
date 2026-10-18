"use client";

import { useState } from "react";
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
export function NavDrawer({ triggerLabel = "Open menu" }: { triggerLabel?: string }) {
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
          <BrandLogo size="sm" decorative />
          <div className="min-w-0">
            <SheetTitle className="font-heading text-lg">HARU Cookies</SheetTitle>
            <SheetDescription>Main menu</SheetDescription>
          </div>
        </SheetHeader>
        <nav aria-label="Main" className="overflow-y-auto px-3 pb-4">
          <NavList onNavigate={() => setOpen(false)} />
        </nav>
      </SheetContent>
    </Sheet>
  );
}
