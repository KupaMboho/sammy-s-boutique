import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { signOut } from "../lib/auth";
import { cleanCode, verifySignInCode } from "../lib/mfa";
import { CenteredCard } from "./Login";
import { Button, ErrorNote, Field, TextInput } from "./ui";

/** After the password, when two-step sign-in is on: the 6-digit code. */
export function CodeStep({ factorId }: { readonly factorId: string }) {
  const client = useQueryClient();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await verifySignInCode(factorId, code);
      // The new session (with the code) re-reads everything keyed on the token.
      await client.invalidateQueries();
    } catch (e) {
      setError(e instanceof Error ? e : new Error(String(e)));
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <CenteredCard title="Enter your code" subtitle="Open your authenticator app">
      <form onSubmit={submit} className="space-y-4">
        <Field label="6-digit code" hint="From the app, under Sammy's Boutique">
          <TextInput
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            required
            value={code}
            onChange={(e) => setCode(cleanCode(e.target.value))}
          />
        </Field>
        {error && <ErrorNote error={error} />}
        <Button type="submit" className="w-full" disabled={busy || code.length !== 6}>
          {busy ? "Checking…" : "Continue"}
        </Button>
        <Button
          kind="quiet"
          className="w-full"
          onClick={() => {
            void signOut().then(() => client.clear());
          }}
        >
          Sign out
        </Button>
      </form>
    </CenteredCard>
  );
}
