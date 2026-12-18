import { PASSWORD_HINT, passwordProblem } from "@sammys/core";
import { type FormEvent, useState } from "react";
import { TwoStep } from "../components/TwoStep";
import { Button, Card, ErrorNote, Field, PageHeader, TextInput } from "../components/ui";
import { supabase } from "../lib/supabase";

/** Everyone can change their own website password. */
export function Account() {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<Error | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setDone(false);
    const problem = passwordProblem(password);
    if (problem) return setError(new Error(problem));
    if (password !== again) return setError(new Error("The two passwords are different."));
    setBusy(true);
    const { error: e } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (e)
      return setError(
        new Error("Could not change the password. Sign out and in again, then retry."),
      );
    setError(null);
    setPassword("");
    setAgain("");
    setDone(true);
  }

  return (
    <>
      <PageHeader title="My sign-in" />
      <Card className="max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <Field label="New password" hint={PASSWORD_HINT}>
            <TextInput
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Field label="Type it again">
            <TextInput
              type="password"
              autoComplete="new-password"
              value={again}
              onChange={(e) => setAgain(e.target.value)}
            />
          </Field>
          {error && <ErrorNote error={error} />}
          {done && (
            <p role="status" className="rounded-lg bg-success-bg p-2 text-sm text-success-fg">
              Password changed.
            </p>
          )}
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Change password"}
          </Button>
        </form>
      </Card>
      <div className="mt-6">
        <TwoStep />
      </div>
    </>
  );
}
