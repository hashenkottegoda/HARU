// Guards every integration test run: tests reset and truncate their database, so they
// must never point at the development or any other database (ARCHITECTURE §8.1).
export function assertTestDatabaseUrl(url: string | undefined): string {
  if (!url) {
    throw new Error("DATABASE_URL_TEST is not set. Copy .env.example to .env.");
  }
  let name: string;
  try {
    name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
  } catch {
    throw new Error("DATABASE_URL_TEST is not a valid URL.");
  }
  if (!name.endsWith("_test")) {
    throw new Error(
      `Refusing to run integration tests against database "${name}": its name must end in "_test".`,
    );
  }
  return url;
}
