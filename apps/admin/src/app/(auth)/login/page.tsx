import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LockKeyhole } from "lucide-react";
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
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-10 bg-welcome">
      <div className="flex w-full max-w-sm flex-col items-center gap-8">
        {/* The logo already spells out "HARU Cookies", so nothing below repeats the name. */}
        <BrandLogo variant="stacked" size="xl" eager />
        <section
          aria-labelledby="sign-in-title"
          className="flex w-full flex-col gap-6 rounded-2xl border bg-card p-6 shadow-sm"
        >
          <header className="flex flex-col gap-1">
            <h1 id="sign-in-title" className="text-2xl">
              Sign in
            </h1>
            <p className="text-pretty text-muted-foreground">
              Welcome back. Let&rsquo;s get baking.
            </p>
          </header>
          <LoginForm next={destination} />
        </section>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <LockKeyhole aria-hidden="true" className="size-4 shrink-0" />
          Admins only. Ask the owner for access.
        </p>
      </div>
    </main>
  );
}
