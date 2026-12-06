import { z } from "zod";
import { hasNoNul } from "@/lib/names";

// ARCHITECTURE §9: passwords need at least 12 characters. 128 is Better Auth's default maximum.
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

const email = z
  .string()
  .trim()
  .min(1, "Enter an email address")
  .max(254, "Email address is too long")
  .toLowerCase()
  .pipe(z.email("Enter a valid email address"));

// Sign-in messages, shared by the server (auth.ts) and the login form.
export const SIGN_IN_MESSAGES = {
  invalid: "Email or password is incorrect.",
  tooManyAttempts: "Too many sign-in attempts. Wait a few minutes and try again.",
  unavailable: "Sign-in is unavailable right now. Please try again.",
} as const;

/** The sign-in form. No password rules here: the form must not hint at the policy. */
export const loginSchema = z.object({
  email,
  password: z
    .string()
    .min(1, "Enter your password")
    .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters`),
});
export type LoginInput = z.infer<typeof loginSchema>;

/** `pnpm admin:create`: a new admin, or a password reset for an existing one. */
export const adminCredentialsSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a name")
    .max(100, "Name is too long")
    .refine(hasNoNul, "Name can't contain a NUL character"),
  email,
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
    .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters`),
});
export type AdminCredentials = z.infer<typeof adminCredentialsSchema>;
