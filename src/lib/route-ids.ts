// Ids in admin URLs are UUIDs. A malformed one can't match a row, so proxy.ts answers 404 before
// the page starts streaming; once a streamed page calls notFound(), the status is already 200
// (Next.js "Status codes" in loading.md).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Dynamic admin routes; each capture group is an id segment. */
const ID_ROUTES: readonly RegExp[] = [
  /^\/inventory\/(?!new\/?$|purchases(?:\/|$))([^/]+)(?:\/(?:edit|stock))?\/?$/,
  /^\/inventory\/(?!new\/|purchases\/)([^/]+)\/options\/([^/]+)\/edit\/?$/,
  /^\/inventory\/purchases\/([^/]+)\/reverse\/?$/,
  /^\/recipes\/(?!new\/?$)([^/]+)(?:\/edit|\/versions\/new)?\/?$/,
  /^\/recipes\/(?!new\/)([^/]+)\/versions\/(?!new\/?$)([^/]+)\/?$/,
  /^\/calculator\/(?!(?:saved|print)\/?$)([^/]+)(?:\/print)?\/?$/,
  /^\/baking\/(?!new\/?$)([^/]+)(?:\/edit)?\/?$/,
];

/** True when `pathname` is a dynamic admin route whose id segment can't be a UUID. */
export function hasMalformedId(pathname: string): boolean {
  for (const route of ID_ROUTES) {
    const match = route.exec(pathname);
    if (match) return match.slice(1).some((id) => !UUID.test(decodeSegment(id)));
  }
  return false;
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}
