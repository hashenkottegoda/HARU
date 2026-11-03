"use client";

import { useEffect } from "react";

// The reel's pause/play button (WCAG 2.2.2: a looping video needs a way to pause it). Shown once
// scripts run; its label and icon follow the video. The video autoplays unless reduced motion is
// set (then it waits, paused on its poster, until the visitor presses play) or the phone blocks
// autoplay (iPhone Low Power Mode): either way the button is how to start it. Pausing keeps it
// paused across pages, since the reel never remounts. It follows the motion setting if it changes.
export function ReelMotion() {
  useEffect(() => {
    const reel = document.querySelector<HTMLElement>(".reel");
    const video = reel?.querySelector("video");
    const button = reel?.querySelector<HTMLButtonElement>(".reel-toggle");
    if (!reel || !video || !button) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      const playing = !video.paused;
      reel.dataset.playing = String(playing);
      button.setAttribute("aria-label", playing ? "Pause the video" : "Play the video");
    };
    let userPaused = false;
    const play = () => {
      video.play().catch(sync);
    };
    const onClick = () => {
      userPaused = !video.paused;
      if (userPaused) video.pause();
      else play();
    };
    const applyMotion = () => {
      if (reduce.matches) video.pause();
      else if (!userPaused) play();
    };
    // If autoplay hadn't started yet (some browsers refuse before the video can play, or while
    // the tab is hidden), try again once it can, unless the visitor paused it or prefers less motion.
    const retry = () => {
      if (video.paused && !userPaused && !reduce.matches && !document.hidden) play();
    };
    reel.classList.add("has-controls");
    button.hidden = false;
    video.addEventListener("play", sync);
    video.addEventListener("pause", sync);
    button.addEventListener("click", onClick);
    reduce.addEventListener("change", applyMotion);
    video.addEventListener("canplay", retry);
    document.addEventListener("visibilitychange", retry);
    applyMotion();
    sync();
    return () => {
      video.removeEventListener("play", sync);
      video.removeEventListener("pause", sync);
      button.removeEventListener("click", onClick);
      reduce.removeEventListener("change", applyMotion);
      video.removeEventListener("canplay", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, []);
  return null;
}
