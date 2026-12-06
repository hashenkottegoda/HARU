import "server-only";
import { z } from "zod";

// The public site's server environment, read the first time the database is used. Keys are
// documented in the root .env.example. Error messages name keys, never values.
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  // Where the admin stores cookie type images; a relative path is from the repo root.
  IMAGE_STORAGE_DIR: z.string().min(1).default("storage/cookie-images"),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const keys = [...new Set(result.error.issues.map((issue) => issue.path.join(".")))];
    throw new Error(`Invalid environment variables: ${keys.join(", ")}. See .env.example.`);
  }
  return result.data;
}

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
