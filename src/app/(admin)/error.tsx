"use client";

import { CircleAlert, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

// Server errors arrive with a generic message and a digest; details stay in the server log.
export default function AdminError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-4 rounded-xl border bg-card px-4 py-12 text-center"
    >
      <CircleAlert aria-hidden="true" className="size-10 text-destructive" />
      <h1 className="text-2xl">Something went wrong</h1>
      <p className="max-w-prose text-muted-foreground">
        This page could not be loaded. Your data has not been changed. Please try again.
      </p>
      <Button onClick={() => retry()}>
        <RotateCcw aria-hidden="true" />
        Try again
      </Button>
    </div>
  );
}
