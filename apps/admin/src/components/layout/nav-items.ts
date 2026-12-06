import {
  BookOpen,
  Calculator,
  ChartColumn,
  CookingPot,
  LayoutDashboard,
  Package,
  PackagePlus,
  Settings,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/inventory", label: "Inventory", icon: Package },
  { href: "/recipes", label: "Recipes", icon: BookOpen },
  { href: "/calculator", label: "Calculator", icon: Calculator },
  { href: "/baking", label: "Baking", icon: CookingPot },
  { href: "/reports", label: "Reports", icon: ChartColumn },
  { href: "/settings", label: "Settings", icon: Settings },
];

// Sticky bottom bar on phones (ARCHITECTURE §7.4).
export const QUICK_ACTIONS: readonly NavItem[] = [
  { href: "/inventory/purchases/new", label: "Add stock", icon: PackagePlus },
  { href: "/calculator", label: "Calculate", icon: Calculator },
  { href: "/baking/new", label: "Record bake", icon: CookingPot },
];

export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function currentSectionLabel(pathname: string): string {
  return NAV_ITEMS.find((item) => isActivePath(pathname, item.href))?.label ?? "HARU Admin";
}
