"use client";

import { useEffect } from "react";

// With reduced motion the CSS hides the reel's video behind its still; this also pauses it, so it
// doesn't keep playing (and downloading) out of sight. It follows the setting if it changes.
export function ReelMotion() {
  useEffect(() => {
    const video = document.querySelector<HTMLVideoElement>(".reel video");
    if (!video) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      if (reduce.matches) {
        video.pause();
        video.preload = "none";
      } else {
        video.play().catch(() => {});
      }
    };
    apply();
    reduce.addEventListener("change", apply);
    return () => reduce.removeEventListener("change", apply);
  }, []);
  return null;
}
