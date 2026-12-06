"use client";

import { useEffect, useEffectEvent } from "react";

/**
 * Next keeps recently visited pages mounted but hidden (React <Activity>), so coming back to a
 * form after it was submitted would show the old values, a stuck "Saving…" button and, worse,
 * the old idempotency key, which would replay the first save instead of recording a new one.
 * Activity re-runs effects when a page is shown again; this resets the form at that moment.
 */
export function useResetOnReturn(submitted: boolean, resetForm: () => void) {
  const onShow = useEffectEvent(() => {
    if (submitted) resetForm();
  });
  useEffect(() => {
    onShow();
  }, []);
}
