"use client";

import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CircleAlert, LogIn } from "lucide-react";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { Input } from "@/components/ui/input";
import { SIGN_IN_MESSAGES, loginSchema, type LoginInput } from "../schemas";

// The same message for an unknown email, a wrong password and a disabled account, so the form
// never reveals which admins exist.
const { invalid: INVALID_CREDENTIALS, tooManyAttempts, unavailable } = SIGN_IN_MESSAGES;

export function LoginForm({ next }: { next: string }) {
  // A new object per failed attempt, so the alert takes focus again even with the same text.
  const [formError, setFormError] = useState<{ message: string } | null>(null);
  const alertRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    // The submit button was disabled while pending, which drops keyboard focus to <body>.
    if (formError) alertRef.current?.focus();
  }, [formError]);
  const showError = (message: string) => setFormError({ message });
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isSubmitSuccessful },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    let response: Response;
    try {
      // Better Auth's rate-limited endpoint; it sets the httpOnly session cookie.
      response = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: values.email, password: values.password }),
      });
    } catch {
      showError(unavailable);
      throw new Error("sign-in failed");
    }
    if (!response.ok) {
      showError(
        response.status === 429
          ? tooManyAttempts
          : response.status >= 500
            ? unavailable
            : INVALID_CREDENTIALS,
      );
      // Keeps isSubmitSuccessful false, so the button comes back.
      throw new Error("sign-in failed");
    }
    // A full load, so the shell renders with the new session from the server.
    window.location.assign(next);
  });

  return (
    <form
      noValidate
      // If this is submitted before hydration (or without JavaScript), POST keeps the password
      // out of the URL, browser history and server logs.
      method="post"
      onSubmit={(event) => {
        onSubmit(event).catch(() => {});
      }}
      className="flex flex-col gap-5"
    >
      {formError && (
        <p
          ref={alertRef}
          role="alert"
          tabIndex={-1}
          className="flex items-start gap-2 rounded-lg border-2 border-destructive bg-card p-3 font-semibold text-destructive"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          {formError.message}
        </p>
      )}
      <FormField id="email" label="Email" error={errors.email?.message}>
        {(control) => (
          <Input
            {...control}
            {...register("email")}
            type="email"
            autoComplete="username"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
          />
        )}
      </FormField>
      <FormField id="password" label="Password" error={errors.password?.message}>
        {(control) => (
          <Input
            {...control}
            {...register("password")}
            type="password"
            autoComplete="current-password"
          />
        )}
      </FormField>
      <SubmitButton
        pending={isSubmitting || isSubmitSuccessful}
        pendingLabel="Signing in…"
        className="w-full"
      >
        <LogIn aria-hidden="true" />
        Sign in
      </SubmitButton>
    </form>
  );
}
