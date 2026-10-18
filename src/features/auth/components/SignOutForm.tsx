"use client";

import { useTransition } from "react";
import { LogOut } from "lucide-react";
import { SubmitButton } from "@/components/forms/SubmitButton";

export function SignOutForm({ signOut }: { signOut: () => Promise<void> }) {
  const [pending, startTransition] = useTransition();
  return (
    <form
      action={signOut}
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          try {
            await signOut();
          } finally {
            // A full load (not a client navigation) clears every admin page from memory.
            window.location.replace("/login");
          }
        });
      }}
    >
      <SubmitButton
        pending={pending}
        pendingLabel="Signing out…"
        variant="outline"
        className="w-full"
      >
        <LogOut aria-hidden="true" />
        Sign out
      </SubmitButton>
    </form>
  );
}
