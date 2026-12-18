import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useAuth } from "../lib/auth";
import {
  type NewAuthenticator,
  cleanCode,
  confirmAuthenticator,
  removeAuthenticator,
  startAuthenticator,
} from "../lib/mfa";
import { Badge, Button, Card, ErrorNote, Field, TextInput } from "./ui";

const asError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));

/** Turn two-step sign-in (authenticator app codes) on or off for this login. */
export function TwoStep() {
  const { factorId } = useAuth();
  const client = useQueryClient();
  const [setup, setSetup] = useState<NewAuthenticator | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);

  const refresh = () => client.invalidateQueries({ queryKey: ["assurance"] });

  async function begin() {
    setBusy(true);
    setError(null);
    try {
      setSetup(await startAuthenticator());
    } catch (e) {
      setError(asError(e));
    } finally {
      setBusy(false);
    }
  }

  async function finish(event: FormEvent) {
    event.preventDefault();
    if (!setup) return;
    setBusy(true);
    setError(null);
    try {
      await confirmAuthenticator(setup.factorId, code);
      setSetup(null);
      setCode("");
      await refresh();
    } catch (e) {
      setError(asError(e));
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    if (!factorId) return;
    setBusy(true);
    setError(null);
    try {
      await removeAuthenticator(factorId);
      setConfirmOff(false);
      await refresh();
    } catch (e) {
      setError(asError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="max-w-md" title="Two-step sign-in">
      <div className="space-y-4">
        {factorId ? (
          <>
            <p className="text-sm text-muted">
              <Badge tone="success">On</Badge> After your password, you also type a code from your
              authenticator app. Someone who learns your password still can&apos;t get in.
            </p>
            <p className="text-sm text-muted">
              The phone asks for a code once when you sign in to backup there.
            </p>
            {confirmOff ? (
              <div className="space-y-2">
                <p className="text-sm text-ink">
                  Turn it off? Your password alone will be enough again.
                </p>
                <div className="flex gap-2">
                  <Button kind="danger" disabled={busy} onClick={() => void turnOff()}>
                    {busy ? "Turning off…" : "Turn off"}
                  </Button>
                  <Button kind="secondary" onClick={() => setConfirmOff(false)}>
                    Keep it on
                  </Button>
                </div>
              </div>
            ) : (
              <Button kind="secondary" onClick={() => setConfirmOff(true)}>
                Turn off
              </Button>
            )}
          </>
        ) : setup ? (
          <form onSubmit={finish} className="space-y-4">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-ink">
              <li>Open an authenticator app (Google Authenticator, Microsoft Authenticator…).</li>
              <li>Scan this picture, or type the key below.</li>
              <li>Enter the 6-digit code it shows.</li>
            </ol>
            <img
              src={setup.qrCode}
              alt="Code to scan with your authenticator app"
              className="mx-auto h-48 w-48 rounded-lg bg-white p-2"
            />
            <p className="break-all rounded-lg bg-page p-2 text-center font-mono text-sm text-ink">
              {setup.secret}
            </p>
            <Field label="6-digit code">
              <TextInput
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(cleanCode(e.target.value))}
              />
            </Field>
            {error && <ErrorNote error={error} />}
            <div className="flex gap-2">
              <Button type="submit" disabled={busy || code.length !== 6}>
                {busy ? "Checking…" : "Turn on"}
              </Button>
              <Button kind="secondary" onClick={() => setSetup(null)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <>
            <p className="text-sm text-muted">
              <Badge tone="neutral">Off</Badge> Add a code from an authenticator app on your phone,
              so a stolen password isn&apos;t enough to sign in.
            </p>
            <p className="rounded-lg bg-warning-bg p-2 text-sm text-warning-fg">
              First update the phone and tablet app to version 0.1.2 or newer (More shows the
              version). Older versions can&apos;t ask for the code, so their backups would stop
              until updated.
            </p>
            <Button disabled={busy} onClick={() => void begin()}>
              {busy ? "Starting…" : "Set up two-step sign-in"}
            </Button>
          </>
        )}
        {error && !setup && <ErrorNote error={error} />}
      </div>
    </Card>
  );
}
