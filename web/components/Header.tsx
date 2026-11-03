import Link from "next/link";
import { Icon } from "./Icons";

// The pink band with the logo on a cream tab hung from its top edge, so the logo always sits on
// its own light ground in its true colours (ARCH D-58). The mark is decorative: the name is
// printed beside it.
export function Header() {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link className="brand" href="/">
          {/* A plain <img>: the export serves files as they are, so next/image would add nothing. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="brand-mark" src="/brand/mark.webp" width={160} height={160} alt="" />
          <span className="wordmark">
            <b>HARU</b>
            <span>Cookies</span>
          </span>
        </Link>
        <p className="top-note">
          <Icon id="i-heart" viewBox="0 0 24 22" />
          <span>
            <span>Home-baked</span> <span>in Sri Lanka</span>
          </span>
        </p>
      </div>
    </header>
  );
}
