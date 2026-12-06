import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { CookieGrid } from "@/features/cookies/components/CookieGrid";
import { listCookies } from "@/features/cookies/queries";
import { SHARED_OPEN_GRAPH } from "@/lib/seo";

// /cookies/: the sample page of the starter structure (docs/STRUCTURE_AND_STACK.md, "The sample
// feature"). The page itself is thin: it calls the feature's query and hands plain data to the
// feature's component. The header text is prerendered; the list is read from the database on
// each request and streams in behind the Suspense fallback.
const TITLE = "Our cookies | HARU Cookies";
const DESCRIPTION = "The cookies HARU bakes in small batches in Colombo, Sri Lanka.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/cookies/" },
  openGraph: { ...SHARED_OPEN_GRAPH, title: TITLE, description: DESCRIPTION, url: "/cookies/" },
};

async function CookieList() {
  // Render on request, never at build time (the build has no database).
  await connection();
  return <CookieGrid cookies={await listCookies()} />;
}

export default function CookiesPage() {
  return (
    <>
      <div className="content">
        <div className="content-inner">
          <header className="greeting">
            <h1>
              Our <em>cookies</em>
            </h1>
            <p className="lede">{DESCRIPTION}</p>
          </header>
        </div>
      </div>
      <div className="below">
        <section className="section" aria-labelledby="cookies-title">
          <div className="wrap">
            <div className="section-head">
              <p className="eyebrow">Fresh from the oven</p>
              <h2 id="cookies-title">Every flavour we bake</h2>
            </div>
            <Suspense fallback={<p className="cookie-empty">Loading the cookies…</p>}>
              <CookieList />
            </Suspense>
          </div>
        </section>
      </div>
    </>
  );
}
