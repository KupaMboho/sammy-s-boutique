import { type ReactNode, useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colour, semantic, space } from "@sammys/ui";
import { authenticateWithBiometrics, biometricsAvailable } from "../lib/lock/biometrics";
import { useLock } from "../lib/lock/LockProvider";
import {
  biometricsEnabled,
  lockedUntil,
  resetFailures,
  setBiometricsEnabled,
  setPin,
  tryUnlock,
} from "../lib/lock/pinStore";
import { Logo } from "./Logo";
import { PinPad } from "./PinPad";
import { Button } from "./ui/Button";
import { Text } from "./ui/Text";

const PIN_LENGTH = 4;

/** First run: create a PIN (enter twice), then offer fingerprint/face. */
export function SetPinScreen() {
  const { pinCreated } = useLock();
  const [first, setFirst] = useState<string | null>(null);
  const [entry, setEntry] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [offerBiometrics, setOfferBiometrics] = useState(false);

  const onDigit = async (digit: string) => {
    const next = entry + digit;
    setEntry(next);
    if (next.length < PIN_LENGTH) return;
    if (first === null) {
      setFirst(next);
      setEntry("");
      setError(null);
    } else if (next === first) {
      try {
        await setPin(next);
      } catch {
        // Never silently stall on the PIN pad: say so and let her try again.
        setFirst(null);
        setEntry("");
        setError("Couldn't save your PIN. Please try again.");
        return;
      }
      if (await biometricsAvailable().catch(() => false)) setOfferBiometrics(true);
      else pinCreated();
    } else {
      setFirst(null);
      setEntry("");
      setError("The PINs didn't match. Start again.");
    }
  };

  if (offerBiometrics) {
    return (
      <Shell>
        <Text variant="title">Use your fingerprint?</Text>
        <Text tone="secondary" style={styles.centre}>
          Unlock with your fingerprint or face. Your PIN still works.
        </Text>
        <View style={styles.actions}>
          <Button
            label="Yes, use fingerprint"
            size="large"
            onPress={async () => {
              // The PIN is saved either way; a failure here only means no fingerprint.
              await setBiometricsEnabled(true).catch(() => undefined);
              pinCreated();
            }}
          />
          <Button label="Not now" variant="ghost" onPress={pinCreated} />
        </View>
      </Shell>
    );
  }

  return (
    <Shell>
      <Text variant="title">{first === null ? "Create a PIN" : "Enter it again"}</Text>
      <Text tone="secondary" style={styles.centre}>
        {first === null ? "4 digits. You'll use it to open the app." : "To make sure it's right."}
      </Text>
      <PinPad
        length={entry.length}
        maxLength={PIN_LENGTH}
        onDigit={onDigit}
        onDelete={() => setEntry(entry.slice(0, -1))}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </Shell>
  );
}

/** Locked: PIN pad, plus a fingerprint prompt if she turned it on. */
export function UnlockScreen() {
  const { unlock } = useLock();
  const [entry, setEntry] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [blockedUntil, setBlockedUntil] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);
  const [useBiometrics, setUseBiometrics] = useState(false);
  const [now, setNow] = useState(Date.now());

  const promptBiometrics = useCallback(async () => {
    if (await authenticateWithBiometrics()) {
      await resetFailures();
      unlock();
    }
  }, [unlock]);

  useEffect(() => {
    (async () => {
      setBlockedUntil(await lockedUntil());
      const enabled = (await biometricsEnabled()) && (await biometricsAvailable());
      setUseBiometrics(enabled);
      if (enabled) await promptBiometrics();
    })();
  }, [promptBiometrics]);

  useEffect(() => {
    if (blockedUntil === null) return;
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= blockedUntil) setBlockedUntil(null);
    }, 1000);
    return () => clearInterval(timer);
  }, [blockedUntil]);

  const onDigit = async (digit: string) => {
    const next = entry + digit;
    setEntry(next);
    if (next.length < PIN_LENGTH) return;
    setChecking(true);
    let result: Awaited<ReturnType<typeof tryUnlock>>;
    try {
      result = await tryUnlock(next);
    } catch {
      // Never leave the pad disabled: say so and let her try again.
      setMessage("Couldn't check your PIN. Please try again.");
      return;
    } finally {
      setChecking(false);
      setEntry("");
    }
    if (result.ok) {
      unlock();
      return;
    }
    setBlockedUntil(result.lockedUntil);
    setMessage(
      result.lockedUntil !== null
        ? "Too many wrong PINs."
        : `Wrong PIN. ${result.attemptsLeft} ${result.attemptsLeft === 1 ? "try" : "tries"} left before a short lock.`,
    );
  };

  const secondsLeft =
    blockedUntil === null ? 0 : Math.max(0, Math.ceil((blockedUntil - now) / 1000));

  return (
    <Shell>
      <Text variant="title">Enter your PIN</Text>
      <PinPad
        length={entry.length}
        maxLength={PIN_LENGTH}
        onDigit={onDigit}
        onDelete={() => setEntry(entry.slice(0, -1))}
        disabled={checking || secondsLeft > 0}
      />
      {secondsLeft > 0 ? (
        <Text style={styles.error}>Locked. Try again in {waitLabel(secondsLeft)}.</Text>
      ) : message ? (
        <Text style={styles.error}>{message}</Text>
      ) : null}
      {useBiometrics ? (
        <Button label="Use fingerprint" variant="ghost" onPress={promptBiometrics} />
      ) : null}
    </Shell>
  );
}

/** "45s", or "15 min" once the wait is long (lockouts grow to an hour). */
function waitLabel(seconds: number): string {
  return seconds < 120 ? `${seconds}s` : `${Math.ceil(seconds / 60)} min`;
}

function Shell({ children }: { readonly children: ReactNode }) {
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.body}>
        <Logo size={72} />
        {children}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: semantic.background },
  body: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space.md,
    padding: space.lg,
  },
  centre: { textAlign: "center" },
  error: { color: colour.danger.fg, textAlign: "center" },
  actions: { alignSelf: "stretch", gap: space.sm, marginTop: space.md },
});
