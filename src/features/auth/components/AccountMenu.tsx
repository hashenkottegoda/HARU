import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/auth/guard";
import { signOut } from "../actions";
import { SignOutForm } from "./SignOutForm";

/**
 * Who is signed in, plus "Sign out". Rendered by the admin layout inside <Suspense>, so the
 * layout's requireAdmin() check happens here without holding up the rest of the shell.
 */
export async function AccountMenu() {
  const admin = await requireAdmin();
  return (
    <section aria-label="Account" className="flex flex-col gap-3 border-t pt-4">
      <div className="min-w-0">
        <p className="text-sm text-muted-foreground">Signed in as</p>
        <p className="font-semibold wrap-anywhere">{admin.name}</p>
        <p className="text-sm wrap-anywhere text-muted-foreground">{admin.email}</p>
      </div>
      <SignOutForm signOut={signOut} />
    </section>
  );
}

export function AccountMenuSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3 border-t pt-4">
      <Skeleton className="h-14" />
      <Skeleton className="h-11" />
    </div>
  );
}
