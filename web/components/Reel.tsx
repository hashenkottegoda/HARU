import { ViewTransition } from "react";
import { ReelMotion } from "./ReelMotion";

// The HARU reel: muted, looping, inline (phones only autoplay muted video). It lives in the root
// layout, so client-side navigation between pages never unmounts it: the video keeps playing
// where it was. When the page changes the reel's size or position, <ViewTransition> glides it there.
//
// The markup is static HTML on purpose: React doesn't write the `muted` attribute into
// server-rendered HTML, and without it phones refuse to autoplay. The video, still, tag and
// sticker are decorative (hidden from screen readers); the one control is the pause/play button
// (WCAG 2.2.2), which ReelMotion shows once scripts run. It is also the way to start the video
// when a phone won't autoplay it (iPhone Low Power Mode) or reduced motion keeps it paused.
// Without scripts the poster shows at once while the video loads, and with reduced motion the
// still replaces it. The round sticker shows on the home page only (CSS).
const REEL_HTML = `
<video aria-hidden="true" src="/video/haru_main-hd.mp4" poster="/video/haru_main-hd-poster.webp" width="720" height="1024"
  autoplay muted loop playsinline preload="auto" disablepictureinpicture></video>
<img class="reel-still" src="/video/haru_main-hd-poster.webp" width="720" height="1024" alt="" />
<span class="reel-tag" aria-hidden="true"><span class="live-dot"></span>Fresh from our kitchen</span>
<svg class="sticker" viewBox="0 0 200 200" aria-hidden="true">
  <defs><path id="ring" d="M100 100m-72 0a72 72 0 1 1 144 0a72 72 0 1 1-144 0" /></defs>
  <circle cx="100" cy="100" r="98" class="sticker-bg" />
  <circle cx="100" cy="100" r="88" class="sticker-line" />
  <text class="sticker-text"><textPath href="#ring" textLength="452">Home-baked · Small batch · Sri Lanka ·</textPath></text>
  <use href="#i-heart" x="74" y="76" width="52" height="48" class="sticker-heart" />
</svg>
<button class="reel-toggle" type="button" aria-label="Pause the video" hidden>
  <svg class="i-pause" aria-hidden="true"><use href="#i-pause" /></svg>
  <svg class="i-play" aria-hidden="true"><use href="#i-play" /></svg>
</button>`;

export function Reel() {
  return (
    <>
      <ViewTransition update="auto" default="none">
        <div className="reel" dangerouslySetInnerHTML={{ __html: REEL_HTML }} />
      </ViewTransition>
      <ReelMotion />
    </>
  );
}
