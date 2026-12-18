import { formatShortDate } from "@sammys/core";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { space } from "@sammys/ui";
import { Banner } from "../components/ui/Banner";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Screen } from "../components/ui/Screen";
import { Text } from "../components/ui/Text";
import { TextField } from "../components/ui/TextField";
import { useApp } from "../lib/AppProvider";
import { type FailedChange, listFailedChanges, retryFailedChanges } from "../lib/sync/localStore";
import { backupLine, changeLabel } from "../lib/sync/status";
import { useSync } from "../lib/sync/SyncProvider";

/**
 * Backup & sync (PLAN.md Phase 5): sign in once per device, see when the last
 * backup happened, force one, and see any change the server refused.
 */
export default function BackupScreen() {
  const sync = useSync();
  const { refreshCounts } = sync;
  const { repo } = useApp();
  const [failed, setFailed] = useState<FailedChange[]>([]);

  const loadFailed = useCallback(async () => {
    setFailed(await listFailedChanges(repo));
  }, [repo]);

  useFocusEffect(
    useCallback(() => {
      void loadFailed();
      void refreshCounts();
    }, [loadFailed, refreshCounts]),
  );

  const retry = async (id?: string) => {
    await retryFailedChanges(repo, id);
    await loadFailed();
    await sync.syncNow();
    await loadFailed();
  };

  return (
    <Screen title="Backup & sync">
      <Card style={styles.group}>
        <Text variant="heading">{backupLine(sync, Date.now())}</Text>
        {sync.email ? <Text tone="secondary">Signed in as {sync.email}</Text> : null}
        {sync.lastBackupAt ? (
          <Text tone="secondary">Last full backup {formatShortDate(sync.lastBackupAt)}</Text>
        ) : null}
        {sync.lastError && sync.phase !== "syncing" ? (
          <Text tone="secondary">Last problem: {sync.lastError}</Text>
        ) : null}
        {sync.phase === "idle" || sync.phase === "offline" || sync.phase === "syncing" ? (
          <Button
            label={sync.phase === "syncing" ? "Backing up…" : "Back up now"}
            disabled={sync.phase === "syncing"}
            onPress={async () => {
              await sync.syncNow();
              await loadFailed();
            }}
          />
        ) : null}
      </Card>

      {sync.phase === "not_configured" ? <NotConfigured /> : null}
      {sync.phase === "signed_out" ? <SignIn /> : null}

      {failed.length > 0 ? (
        <>
          <Banner
            tone="danger"
            title="Some changes could not be backed up"
            message="They are safe on this device. The reason is under each one. Try again after the problem is fixed, or show this screen to whoever set up the app."
          />
          <Card style={styles.group}>
            {failed.map((change) => (
              <View key={change.id} style={styles.failed}>
                <Text>{changeLabel(change.table, change.op)}</Text>
                <Text variant="caption" tone="secondary">
                  {formatShortDate(change.createdAt)} · tried {change.attempts} times
                </Text>
                {change.error ? (
                  <Text variant="caption" tone="secondary">
                    {change.error}
                  </Text>
                ) : null}
                <Button label="Try again" variant="secondary" onPress={() => retry(change.id)} />
              </View>
            ))}
            {failed.length > 1 ? <Button label="Try all again" onPress={() => retry()} /> : null}
          </Card>
        </>
      ) : null}

      {sync.email ? (
        <Card style={styles.group}>
          <Text tone="secondary">
            Signing out stops backups from this device. Everything stays on the device.
          </Text>
          <Button
            label="Sign out"
            variant="ghost"
            onPress={() =>
              Alert.alert(
                "Sign out of backup?",
                sync.pending > 0
                  ? `${sync.pending} changes have not backed up yet. They stay on this device and back up when you sign in again.`
                  : "Sales stay on this device. Sign in again to carry on backing up.",
                [
                  { text: "Cancel", style: "cancel" },
                  { text: "Sign out", style: "destructive", onPress: () => void sync.signOut() },
                ],
              )
            }
          />
        </Card>
      ) : null}
    </Screen>
  );
}

function SignIn() {
  const sync = useSync();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [askCode, setAskCode] = useState(false);
  const [code, setCode] = useState("");

  const explain = (e: unknown) =>
    e instanceof Error && !/network request failed/i.test(e.message)
      ? e.message
      : "Could not reach the backup. Check the internet connection and try again.";

  const submit = async () => {
    if (!email.trim() || !password) {
      setError("Enter the backup email and password");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await sync.signIn(email, password);
      setPassword("");
      if (result === "needs_code") setAskCode(true);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async () => {
    setBusy(true);
    setError(null);
    try {
      await sync.verifyCode(code);
      setAskCode(false);
      setCode("");
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  };

  if (askCode) {
    return (
      <Card style={styles.group}>
        <Text variant="heading">Enter your code</Text>
        <Text tone="secondary">
          This account has two-step sign-in. Open your authenticator app and type the 6-digit code
          for Sammy&apos;s Boutique.
        </Text>
        <TextField
          label="6-digit code"
          value={code}
          onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={6}
          error={error ?? undefined}
          onSubmitEditing={submitCode}
        />
        <Button
          label={busy ? "Checking…" : "Sign in"}
          disabled={busy || code.length !== 6}
          onPress={submitCode}
        />
        <Button
          label="Back"
          variant="ghost"
          onPress={() => {
            sync.cancelCode();
            setAskCode(false);
            setCode("");
            setError(null);
          }}
        />
      </Card>
    );
  }

  return (
    <Card style={styles.group}>
      <Text variant="heading">Sign in to back up</Text>
      <Text tone="secondary">
        Use the same email and password on the phone and the tablet. You only sign in once on each
        device; the PIN keeps the app locked after that. After a reinstall, signing in brings every
        sale back.
      </Text>
      <TextField
        label="Email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="username"
      />
      <TextField
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="password"
        textContentType="password"
        error={error ?? undefined}
        onSubmitEditing={submit}
      />
      <Button label={busy ? "Signing in…" : "Sign in"} disabled={busy} onPress={submit} />
    </Card>
  );
}

function NotConfigured() {
  return (
    <Card style={styles.group}>
      <Text>
        This copy of the app was built without a backup server, so everything stays on this device
        only. Sales, stock and reports all work as normal.
      </Text>
      <Text tone="secondary">
        For whoever builds the app: set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_KEY and
        build again (docs/SUPABASE_SETUP.md).
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
  failed: { gap: space.xxs, paddingBottom: space.sm },
});
