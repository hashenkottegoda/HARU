import type { CookieCard } from "../cookies.calc";

// UI only: receives plain, already-shaped data (strings) and renders it. No database access and
// no business rules here. It reuses the home page's flavour cards so the site looks like one site.
export function CookieGrid({ cookies }: { cookies: CookieCard[] }) {
  if (cookies.length === 0) {
    return <p className="cookie-empty">Fresh flavours are on their way. Check back soon.</p>;
  }
  return (
    <div className="flavours">
      {cookies.map((cookie) => (
        <article className="flavour" key={cookie.id}>
          <figure className="photo">
            {/* A plain <img>: photos are already sized WebP files, so next/image adds nothing. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={cookie.imageUrl ?? "/brand/mark.webp"}
              width={960}
              height={720}
              alt={cookie.imageUrl ? `A ${cookie.name} cookie` : ""}
              loading="lazy"
            />
          </figure>
          <div className="flavour-body">
            <h3>{cookie.name}</h3>
            {cookie.summary ? <p>{cookie.summary}</p> : null}
          </div>
        </article>
      ))}
    </div>
  );
}
