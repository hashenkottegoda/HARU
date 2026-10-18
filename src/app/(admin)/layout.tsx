import { Suspense } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { AccountMenu, AccountMenuSkeleton } from "@/features/auth/components/AccountMenu";

// The account menu calls requireAdmin() for the layout (ARCHITECTURE §9). It streams in behind
// <Suspense> so the shell stays in the static shell (D-15). Layouts don't re-run on every
// navigation, so each page also calls requireAdmin() itself.
export default function AdminLayout({ children }: LayoutProps<"/">) {
  return (
    <AppShell
      account={
        <Suspense fallback={<AccountMenuSkeleton />}>
          <AccountMenu />
        </Suspense>
      }
    >
      {children}
    </AppShell>
  );
}
