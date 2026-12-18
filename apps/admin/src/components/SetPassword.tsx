import { PASSWORD_HINT, passwordProblem } from "@sammys/core";
import { type FormEvent, useState } from "react";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";
import { CenteredCard } from "./Login";
import { Button, ErrorNote, Field, TextInput } from "./ui";

/** After an invite or reset link: choose the password for this login. */
export function SetPassword() {
  const { passwordSet } = useAuth();
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem = passwordProblem(password);
    if (problem) {
      setError(new Error(problem));
      return;
    }
    if (password !== again) {
      setError(new Error("The two passwords are different."));
      return;
    }
    setBusy(true);
    const { error: e } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (e) {
      setError(new Error("Could not save the password. Open the link from the email again."));
      return;
    }
    window.history.replaceState(null, "", window.location.pathname);
    passwordSet();
  }

  return (
    <CenteredCard
      title="Choose a password"
      subtitle="You will use it to sign in to the admin website."
    >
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
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? "Saving…" : "Save password"}
        </Button>
      </form>
    </CenteredCard>
  );
}
