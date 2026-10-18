import "server-only";
import { z } from "zod";

// Server environment, validated once at startup (src/instrumentation.ts).
// Keys are documented in .env.example. Error messages name keys, never values.
// Zod 4 still runs refinements after z.url() fails, so this must not throw on bad input.
function hasHostAndDatabase(value: string): boolean {
  try {
    const url = new URL(value);
    return url.hostname !== "" && url.pathname.length > 1;
  } catch {
    return false;
  }
}

// Plain http is only acceptable on this machine (D-22); anywhere else the session cookie
// would travel unencrypted and lose its Secure flag.
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
function isHttpsOrLoopback(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || LOOPBACK_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

// What lib/db.ts needs. Kept separate so importing the database client (e.g. while
// `next build` collects route config) doesn't require the auth secret (D-27).
const databaseEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z
    .url({ protocol: /^postgres(ql)?$/ })
    .refine(hasHostAndDatabase, "must include a host and a database name"),
});

const envSchema = databaseEnvSchema.extend({
  // Signs session cookies. Generate with `openssl rand -base64 32`.
  BETTER_AUTH_SECRET: z.string().min(32, "must be at least 32 characters"),
  // The origin admins open in the browser, e.g. http://localhost:3000.
  BETTER_AUTH_URL: z
    .url({ protocol: /^https?$/ })
    .refine(isHttpsOrLoopback, "must use https unless it is localhost"),
});

export type Env = z.infer<typeof envSchema>;
export type DatabaseEnv = z.infer<typeof databaseEnvSchema>;

function parseWith<T>(schema: z.ZodType<T>, source: Record<string, string | undefined>): T {
  const result = schema.safeParse(source);
  if (!result.success) {
    const keys = [...new Set(result.error.issues.map((issue) => issue.path.join(".")))];
    throw new Error(`Invalid environment variables: ${keys.join(", ")}. See .env.example.`);
  }
  return result.data;
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  return parseWith(envSchema, source);
}

export function parseDatabaseEnv(source: Record<string, string | undefined>): DatabaseEnv {
  return parseWith(databaseEnvSchema, source);
}

let cached: Env | undefined;
let cachedDatabase: DatabaseEnv | undefined;

/** The full environment. Validated at server startup (instrumentation.ts) and by auth. */
export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

/** Only the database keys, for lib/db.ts. */
export function getDatabaseEnv(): DatabaseEnv {
  cachedDatabase ??= parseDatabaseEnv(process.env);
  return cachedDatabase;
}
