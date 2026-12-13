import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PASSWORD_RESET_SENT_MESSAGE, signInErrorMessage } from "@sammys/core";
import { supabase } from "../lib/supabase";

const schema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

type FormValues = z.infer<typeof schema>;

/**
 * Owner/manager sign in with a personal Supabase account (ADR-010) — the admin
 * portal, unlike the tablet, never uses shared-device or PIN auth.
 */
export function Login() {
  const [serverError, setServerError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  async function onSubmit(values: FormValues) {
    setServerError(null);
    setNotice(null);
    const { error } = await supabase.auth.signInWithPassword(values);
    // Never the raw GoTrue message: "Email not confirmed" and friends are only
    // ever returned for an address that exists, which turns this public form
    // into a way to ask whether someone has an account here.
    if (error) setServerError(signInErrorMessage(error));
  }

  /**
   * Without this, a locked-out owner has to be recovered through the Supabase
   * dashboard — and the owner is the only account that can provision anyone
   * else, so that failure mode strands the whole shop.
   *
   * The confirmation is deliberately identical whether or not the address
   * exists: telling an unauthenticated visitor which emails have accounts is
   * an account-enumeration leak, and this form is public.
   */
  async function handleReset() {
    setServerError(null);
    setNotice(null);
    const email = getValues("email").trim();
    if (!email) {
      setServerError("Enter your email address first, then tap reset.");
      return;
    }
    setResetting(true);
    try {
      // Back to the app root, not a bespoke route: AuthProvider already
      // listens for PASSWORD_RECOVERY and swaps in the SetPassword screen.
      await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
      setNotice(PASSWORD_RESET_SENT_MESSAGE);
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-navy-900 p-md">
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="w-full max-w-sm rounded-lg bg-card p-xl shadow-lg"
        noValidate
      >
        <h1 className="text-xl font-semibold text-foreground">Sammy's Boutique Admin</h1>
        <p className="mt-xs text-sm text-muted-foreground">Sign in with your owner or manager account.</p>

        <label className="mt-lg block text-sm font-medium text-foreground" htmlFor="email">
          Email
        </label>
        <Input id="email" type="email" autoComplete="username" className="mt-xs" {...register("email")} />
        {errors.email && <p className="mt-xs text-sm text-danger-fg">{errors.email.message}</p>}

        <label className="mt-md block text-sm font-medium text-foreground" htmlFor="password">
          Password
        </label>
        <Input id="password" type="password" autoComplete="current-password" className="mt-xs" {...register("password")} />
        {errors.password && <p className="mt-xs text-sm text-danger-fg">{errors.password.message}</p>}

        {notice && (
          <p className="mt-md rounded-md bg-success-bg px-sm py-sm text-sm text-success-fg">{notice}</p>
        )}

        {serverError && (
          <p className="mt-md rounded-md bg-danger-bg px-sm py-sm text-sm text-danger-fg">
            {serverError}
          </p>
        )}

        <Button type="submit" disabled={isSubmitting} className="mt-lg w-full">
          {isSubmitting ? "Signing in..." : "Sign in"}
        </Button>

        <button
          type="button"
          onClick={() => void handleReset()}
          disabled={resetting}
          className="mt-md w-full text-sm text-muted-foreground underline disabled:opacity-60"
        >
          {resetting ? "Sending..." : "Forgot your password?"}
        </button>
      </form>
    </div>
  );
}
