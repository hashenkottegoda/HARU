"use client";

import { useState, useSyncExternalStore } from "react";
import { Copy, Printer, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";

const noSubscription = () => () => {};

/** Print, and share as text: the Web Share API when there is one, otherwise the clipboard. */
export function SheetActions({ title, text }: { title: string; text: string }) {
  const [status, setStatus] = useState<string | null>(null);
  // Known only in the browser; the server render (and hydration) assume no Web Share.
  const canShare = useSyncExternalStore(
    noSubscription,
    () => typeof navigator.share === "function",
    () => false,
  );

  async function share() {
    setStatus(null);
    try {
      if (canShare) {
        await navigator.share({ title, text });
      } else {
        await navigator.clipboard.writeText(text);
        setStatus("Copied the sheet as text.");
      }
    } catch (error) {
      // Closing the share sheet is not an error.
      if (error instanceof DOMException && error.name === "AbortError") return;
      setStatus("Couldn't share or copy. Select the text and copy it instead.");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <Button type="button" onClick={() => window.print()}>
        <Printer aria-hidden="true" />
        Print
      </Button>
      <Button type="button" variant="outline" onClick={() => void share()}>
        {canShare ? <Share2 aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {canShare ? "Share" : "Copy as text"}
      </Button>
      <p role="status" className="text-sm font-semibold">
        {status}
      </p>
    </div>
  );
}
