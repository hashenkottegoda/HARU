"use client";

import { useEffect } from "react";

// The reel's pause/play button (WCAG 2.2.2: a looping video needs a way to pause it). Shown once
// scripts run; its label and icon follow the video. The video autoplays on every device, also with
// the OS "Reduce Motion" setting on (owner's decision, ARCH D-60: a silent, slow product loop
// with a visible pause button). It retries once the video can play and when the tab becomes
// visible. Where the browser still refuses (iPhone Low Power Mode, data savers), the visitor's
// first tap, click or key press anywhere starts it (that counts as a user gesture). Pausing with
// the button is never overridden and keeps it paused across pages, since the reel never remounts.
const GESTURES = ["pointerdown", "touchend", "click", "keydown"] as const;

export function ReelMotion() {
  useEffect(() => {
    const reel = document.querySelector<HTMLElement>(".reel");
    const video = reel?.querySelector("video");
    const button = reel?.querySelector<HTMLButtonElement>(".reel-toggle");
    if (!reel || !video || !button) return;
    // iOS only autoplays muted video, and React/hydration can drop the `muted` property.
    video.muted = true;
    video.defaultMuted = true;
    const sync = () => {
      const playing = !video.paused;
      reel.dataset.playing = String(playing);
      button.setAttribute("aria-label", playing ? "Pause the video" : "Play the video");
    };
    let userPaused = false;
    let listening = false;
    // The button handles its own taps; any other gesture starts a refused autoplay.
    const onGesture = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(".reel-toggle")) return;
      if (userPaused || !video.paused) stopListening();
      else play();
    };
    const stopListening = () => {
      if (!listening) return;
      listening = false;
      for (const type of GESTURES) document.removeEventListener(type, onGesture, true);
    };
    const listenForGesture = () => {
      if (listening || userPaused || !video.paused) return;
      listening = true;
      for (const type of GESTURES)
        document.addEventListener(type, onGesture, { capture: true, passive: true });
    };
    const play = () => {
      if (userPaused) return;
      video.muted = true;
      video.play().then(
        () => {
          stopListening();
          sync();
        },
        () => {
          sync();
          listenForGesture();
        },
      );
    };
    const onClick = () => {
      userPaused = !video.paused;
      if (userPaused) {
        stopListening();
        video.pause();
      } else play();
    };
    const retry = () => {
      if (video.paused && !userPaused && !document.hidden) play();
    };
    const onPlaying = () => {
      stopListening();
      sync();
    };
    reel.classList.add("has-controls");
    button.hidden = false;
    video.addEventListener("play", sync);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("pause", sync);
    button.addEventListener("click", onClick);
    video.addEventListener("canplay", retry);
    video.addEventListener("loadeddata", retry);
    document.addEventListener("visibilitychange", retry);
    if (!document.hidden) play();
    sync();
    return () => {
      stopListening();
      video.removeEventListener("play", sync);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("pause", sync);
      button.removeEventListener("click", onClick);
      video.removeEventListener("canplay", retry);
      video.removeEventListener("loadeddata", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, []);
  return null;
}
