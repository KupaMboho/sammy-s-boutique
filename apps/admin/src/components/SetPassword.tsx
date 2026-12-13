import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";

const schema = z
  .object({
    password: z.string().min(8, "At least 8 characters"),
    confirm: z.string(),
  })
  .refine((values) => values.password === values.confirm, {
    message: "Passwords don't match",
    path: ["confirm"],
  });
type FormValues = z.infer<typeof schema>;

/**
 * Shown when the session came from an invite/recovery link (auth.tsx's
 * needsPasswordSetup). That session is real but temporary — until this screen
 * completes, the account has no usable password, so skipping this would silently
 * strand the person with no way to log back in once the session ends.
 */
export function SetPassword() {
  const { completePasswordSetup } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  async function onSubmit(values: FormValues) {
    setServerError(null);
    const { error } = await supabase.auth.updateUser({ password: values.password });
    if (error) {
      setServerError(error.message);
      return;
    }
    completePasswordSetup();
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-navy-900 p-md">
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="w-full max-w-sm rounded-lg bg-card p-xl shadow-lg"
        noValidate
      >
        <h1 className="text-xl font-semibold text-foreground">Set your password</h1>
        <p className="mt-xs text-sm text-muted-foreground">
          This finishes setting up your Sammy's Boutique Admin account.
        </p>

        <label className="mt-lg block text-sm font-medium text-foreground" htmlFor="password">
          New password
        </label>
        <Input id="password" type="password" autoComplete="new-password" autoFocus className="mt-xs" {...register("password")} />
        {errors.password && <p className="mt-xs text-sm text-danger-fg">{errors.password.message}</p>}

        <label className="mt-md block text-sm font-medium text-foreground" htmlFor="confirm">
          Confirm password
        </label>
        <Input id="confirm" type="password" autoComplete="new-password" className="mt-xs" {...register("confirm")} />
        {errors.confirm && <p className="mt-xs text-sm text-danger-fg">{errors.confirm.message}</p>}

        {serverError && (
          <p className="mt-md rounded-md bg-danger-bg px-sm py-sm text-sm text-danger-fg">{serverError}</p>
        )}

        <Button type="submit" disabled={isSubmitting} className="mt-lg w-full">
          {isSubmitting ? "Saving..." : "Set password"}
        </Button>
      </form>
    </div>
  );
}
