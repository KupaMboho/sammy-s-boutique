import { type FormEvent, useState } from "react";
import { supabase } from "../lib/supabase";
import { Button, ErrorNote, Field, TextInput } from "./ui";

export function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [resetSent, setResetSent] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (e) setError(new Error("That email and password do not match. Check them and try again."));
  }

  async function forgot() {
    if (!email.trim()) {
      setError(new Error("Type your email first, then choose Forgot password."));
      return;
    }
    setError(null);
    const { error: e } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: window.location.origin,
    });
    if (e) setError(new Error("Could not send the email. Try again in a minute."));
    else setResetSent(true);
  }

  return (
    <CenteredCard title="Sammy's Boutique" subtitle="Admin sign in">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email">
          <TextInput
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field label="Password">
          <TextInput
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        {error && <ErrorNote error={error} />}
        {resetSent && (
          <p role="status" className="rounded-lg bg-success-bg p-3 text-sm text-success-fg">
            If that email has a login, a reset link is on its way.
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
        <Button kind="quiet" className="w-full" onClick={() => void forgot()}>
          Forgot password
        </Button>
      </form>
    </CenteredCard>
  );
}

export function CenteredCard({
  title,
  subtitle,
  children,
}: {
  readonly title: string;
  readonly subtitle: string;
  readonly children: React.ReactNode;
}) {
  return (
    <main className="flex min-h-full items-center justify-center bg-gradient-to-br from-page via-raised to-mist p-4">
      <div className="w-full max-w-sm rounded-2xl bg-raised p-8 shadow-card">
        <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-side font-display text-3xl text-side-ink">
          S
        </div>
        <h1 className="text-center font-display text-3xl font-semibold text-ink">{title}</h1>
        <p className="mb-6 text-center text-sm text-muted">{subtitle}</p>
        {children}
      </div>
    </main>
  );
}
