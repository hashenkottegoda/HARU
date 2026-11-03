// The site's icons as one SVG sprite, referenced with <use href="#i-…" />. Glyphs from Lucide
// (ISC licence), as in the email signature card (ARCH D-55).
export function Sprite() {
  return (
    <svg className="sprite" aria-hidden="true">
      <symbol id="i-heart" viewBox="0 0 24 22">
        <path
          fill="currentColor"
          d="M12 21.4 10.3 19.9C4.2 14.4 0 10.6 0 6.1 0 2.6 2.7 0 6.2 0c2 0 3.9.9 5.8 2.9C13.9.9 15.8 0 17.8 0 21.3 0 24 2.6 24 6.1c0 4.5-4.2 8.3-10.3 13.8L12 21.4Z"
        />
      </symbol>
      <symbol id="i-batch" viewBox="0 0 24 24">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 11h18M5 11V8a7 7 0 0 1 14 0v3M4 11l1 8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2l1-8"
        />
      </symbol>
      <symbol id="i-leaf" viewBox="0 0 24 24">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10ZM2 21c0-3 1.9-5.4 5.2-6.1C9.5 14.4 12 13 13 12"
        />
      </symbol>
      <symbol id="i-gift" viewBox="0 0 24 24">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 8h18v4H3zM12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"
        />
      </symbol>
      <symbol id="i-instagram" viewBox="0 0 24 24">
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="2" y="2" width="20" height="20" rx="5" />
          <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
          <path d="M17.5 6.5h.01" />
        </g>
      </symbol>
      <symbol id="i-facebook" viewBox="0 0 24 24">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"
        />
      </symbol>
      <symbol id="i-chat" viewBox="0 0 24 24">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"
        />
      </symbol>
      <symbol id="i-phone" viewBox="0 0 24 24">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"
        />
      </symbol>
      <symbol id="i-mail" viewBox="0 0 24 24">
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
        </g>
      </symbol>
      <symbol id="i-globe" viewBox="0 0 24 24">
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
          <path d="M2 12h20" />
        </g>
      </symbol>
      <symbol id="i-pause" viewBox="0 0 24 24">
        <path
          fill="currentColor"
          d="M7 4h3.5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm6.5 0H17a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z"
        />
      </symbol>
      <symbol id="i-play" viewBox="0 0 24 24">
        <path
          fill="currentColor"
          d="M7.5 4.2c-.7-.4-1.5.1-1.5.9v13.8c0 .8.8 1.3 1.5.9l11.3-6.9c.6-.4.6-1.3 0-1.7L7.5 4.2Z"
        />
      </symbol>
      <symbol id="i-arrow" viewBox="0 0 24 24">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M5 12h14M13 6l6 6-6 6"
        />
      </symbol>
    </svg>
  );
}

export function Icon({
  id,
  viewBox = "0 0 24 24",
  className,
}: {
  id: string;
  viewBox?: string;
  className?: string;
}) {
  return (
    <svg viewBox={viewBox} aria-hidden="true" className={className}>
      <use href={`#${id}`} />
    </svg>
  );
}
