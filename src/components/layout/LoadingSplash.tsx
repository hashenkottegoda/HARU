import { BrandLogo } from "@/components/brand/BrandLogo";

export function LoadingSplash() {
  return (
    <div role="status" className="flex min-h-[50dvh] flex-col items-center justify-center gap-3">
      <BrandLogo
        variant="stacked"
        size="xl"
        decorative
        eager
        className="animate-pulse motion-reduce:animate-none"
      />
      <p className="text-muted-foreground">Loading…</p>
    </div>
  );
}
