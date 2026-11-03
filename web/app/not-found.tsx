import type { Metadata } from "next";
import Link from "next/link";

// Next marks the not-found page noindex itself.
export const metadata: Metadata = { title: "Page not found | HARU Cookies" };

export default function NotFound() {
  return (
    <div className="content lost">
      <div className="content-inner">
        <header className="greeting">
          <h1>
            This cookie <em>crumbled.</em>
          </h1>
          <p className="lede">The page you&apos;re looking for isn&apos;t here.</p>
        </header>
        <Link className="btn btn-primary" href="/">
          Back to HARU Cookies
        </Link>
      </div>
    </div>
  );
}
