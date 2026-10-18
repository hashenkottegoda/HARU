import { AppShell } from "@/components/layout/AppShell";

// Milestone 1 adds requireAdmin() here and on every data-loading page (ARCHITECTURE §9).
export default function AdminLayout({ children }: LayoutProps<"/">) {
  return <AppShell>{children}</AppShell>;
}
