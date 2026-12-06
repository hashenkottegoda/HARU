"use client";

import { usePathname } from "next/navigation";
import { currentSectionLabel } from "./nav-items";

export function CurrentSectionTitle() {
  return <>{currentSectionLabel(usePathname())}</>;
}
