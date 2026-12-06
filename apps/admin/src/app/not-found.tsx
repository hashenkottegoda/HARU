import type { Metadata } from "next";
import Link from "next/link";
import { House } from "lucide-react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 py-12 text-center">
      <BrandLogo variant="stacked" size="xl" eager />
      <h1 className="text-3xl">Page not found</h1>
      <p className="max-w-prose text-muted-foreground">
        We couldn’t find that page. It may have moved, or the address may be mistyped.
      </p>
      <Button asChild>
        <Link href="/">
          <House aria-hidden="true" />
          Back to the dashboard
        </Link>
      </Button>
    </main>
  );
}
