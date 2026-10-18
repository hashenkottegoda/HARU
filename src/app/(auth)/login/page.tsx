import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { LoginForm } from "@/features/auth/components/LoginForm";
import { safeRedirectPath } from "@/features/auth/redirect";
import { getAdmin } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  const destination = safeRedirectPath(next);
  // Already signed in: go straight on. Checked on the server, so a stale cookie lands here.
  if (await getAdmin()) redirect(destination);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-sm flex-col items-center gap-6">
        <BrandLogo size="xl" eager />
        <div className="text-center">
          <h1 className="text-3xl">Sign in</h1>
          <p className="mt-1 text-muted-foreground">HARU Cookies admin</p>
        </div>
        <div className="w-full rounded-xl border bg-card p-5 shadow-sm sm:p-6">
          <LoginForm next={destination} />
        </div>
        <p className="text-center text-sm text-muted-foreground">
          No account? Ask the owner to create one for you.
        </p>
      </div>
    </main>
  );
}
