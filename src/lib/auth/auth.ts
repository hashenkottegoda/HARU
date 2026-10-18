import "server-only";
import { createHash } from "node:crypto";
import { BASE_ERROR_CODES, betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/lib/db";
import { getEnv } from "@/lib/env";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  SIGN_IN_MESSAGES,
} from "@/features/auth/schemas";

// Better Auth setup (ARCHITECTURE §9, D-07). This is the only file under src/lib/auth that may
// use Prisma (lint-enforced). Pages, actions and route handlers go through ./guard.ts.

export const SESSION_EXPIRES_IN_SECONDS = 60 * 60 * 24 * 7;
const SESSION_REFRESH_AGE_SECONDS = 60 * 60 * 24;

/** Per client IP (Better Auth's limiter). */
export const SIGN_IN_IP_LIMIT = { window: 60, max: 5 } as const;
/**
 * Per account, keyed by the email. The IP limit trusts X-Forwarded-For, which a client can set
 * (Next.js only fills it in when missing), so this one is what stops a brute force that rotates
 * that header. A successful sign-in clears the account's count.
 */
export const SIGN_IN_ACCOUNT_LIMIT = { window: 15 * 60, max: 10 } as const;

const SIGN_IN_PATH = "/sign-in/email";

/** The limiter row key for an email: a SHA-256, so the table holds no addresses. */
export function signInAttemptKey(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

/** Counts one sign-in attempt for the email. Returns false once the window's limit is used. */
export async function consumeSignInAttempt(email: string): Promise<boolean> {
  const key = signInAttemptKey(email);
  const window = SIGN_IN_ACCOUNT_LIMIT.window;
  // One atomic statement, so parallel attempts can't both read a stale count.
  const [row] = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO auth_sign_in_attempts AS a (key, count, window_started_at)
    VALUES (${key}, 1, now())
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN a.window_started_at <= now() - ${window} * interval '1 second'
                   THEN 1 ELSE a.count + 1 END,
      window_started_at = CASE WHEN a.window_started_at <= now() - ${window} * interval '1 second'
                               THEN now() ELSE a.window_started_at END
    RETURNING count`;
  // Rows from finished windows are useless; dropping them keeps the table from growing when
  // someone posts endless made-up emails (security review L2).
  await db.$executeRaw`
    DELETE FROM auth_sign_in_attempts
    WHERE window_started_at <= now() - ${window} * interval '1 second'`;
  return (row?.count ?? Number.POSITIVE_INFINITY) <= SIGN_IN_ACCOUNT_LIMIT.max;
}

async function clearSignInAttempts(email: string): Promise<void> {
  await db.signInAttempt.deleteMany({ where: { key: signInAttemptKey(email) } });
}

/** Plain http is allowed only on this machine, where localhost and 127.0.0.1 are the same app. */
function trustedOrigins(baseURL: string): string[] {
  const url = new URL(baseURL);
  const origins = new Set([url.origin]);
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
    const port = url.port ? `:${url.port}` : "";
    origins.add(`${url.protocol}//localhost${port}`);
    origins.add(`${url.protocol}//127.0.0.1${port}`);
  }
  return [...origins];
}

function emailFromBody(body: unknown): string {
  if (typeof body === "object" && body !== null && "email" in body) {
    return typeof body.email === "string" ? body.email : "";
  }
  return "";
}

function createAuth() {
  const env = getEnv();
  return betterAuth({
    appName: "HARU Admin",
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: trustedOrigins(env.BETTER_AUTH_URL),
    database: prismaAdapter(db, { provider: "postgresql" }),
    emailAndPassword: {
      enabled: true,
      // Admins are created with `pnpm admin:create` only (D-04).
      disableSignUp: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
    },
    session: {
      expiresIn: SESSION_EXPIRES_IN_SECONDS,
      updateAge: SESSION_REFRESH_AGE_SECONDS,
    },
    user: {
      additionalFields: {
        role: { type: "string", required: false, input: false },
        disabledAt: { type: "date", required: false, input: false },
      },
    },
    rateLimit: {
      // Better Auth only enables it in production by default.
      enabled: true,
      storage: "database",
      customRules: { [SIGN_IN_PATH]: SIGN_IN_IP_LIMIT },
    },
    databaseHooks: {
      session: {
        create: {
          // Disabled admins get no new sessions (ARCH §9). Better Auth has already checked the
          // password, so answer exactly like a wrong one: a different error would confirm it.
          before: async (session) => {
            const user = await db.user.findUnique({
              where: { id: session.userId },
              select: { role: true, disabledAt: true },
            });
            if (!user || user.role !== "ADMIN" || user.disabledAt) {
              throw APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_EMAIL_OR_PASSWORD);
            }
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== SIGN_IN_PATH) return;
        if (!(await consumeSignInAttempt(emailFromBody(ctx.body)))) {
          throw new APIError("TOO_MANY_REQUESTS", { message: SIGN_IN_MESSAGES.tooManyAttempts });
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path === SIGN_IN_PATH && ctx.context.newSession) {
          await clearSignInAttempts(emailFromBody(ctx.body));
        }
      }),
    },
    advanced: {
      // Explicit, because Better Auth skips its origin check when NODE_ENV is "test", and the
      // integration tests must see the same CSRF protection as the running app.
      disableOriginCheck: false,
      disableCSRFCheck: false,
    },
    telemetry: { enabled: false },
    // Must stay last: it copies Set-Cookie from auth.api calls onto the Next.js response.
    plugins: [nextCookies()],
  });
}

type Auth = ReturnType<typeof createAuth>;
let instance: Auth | undefined;

/**
 * Created on first use rather than at import, so `next build` (which imports route modules)
 * doesn't need the auth secret. The server still fails fast at startup (instrumentation.ts).
 */
export function getAuth(): Auth {
  instance ??= createAuth();
  return instance;
}
