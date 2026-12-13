import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, Switch, View } from "react-native";
import { semantic, space, tapTarget } from "@sammys/ui";
import { Logo } from "../../components/Logo";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Screen } from "../../components/ui/Screen";
import { Text } from "../../components/ui/Text";
import { useApp } from "../../lib/AppProvider";
import { biometricsAvailable } from "../../lib/lock/biometrics";
import { useLock } from "../../lib/lock/LockProvider";
import { biometricsEnabled, setBiometricsEnabled } from "../../lib/lock/pinStore";

export default function MoreScreen() {
  const { db, device } = useApp();
  const { lock } = useLock();
  const router = useRouter();
  const [canUseBiometrics, setCanUseBiometrics] = useState(false);
  const [bioOn, setBioOn] = useState(false);
  const [pending, setPending] = useState<number | null>(null);

  useEffect(() => {
    (async () => {
      setCanUseBiometrics(await biometricsAvailable());
      setBioOn(await biometricsEnabled());
      const row = await db.getFirstAsync<{ n: number }>(
        "select count(*) as n from _outbox where status <> 'synced'",
      );
      setPending(row?.n ?? 0);
    })();
  }, [db]);

  return (
    <Screen title="More">
      <Card style={styles.brand}>
        <Logo size={64} />
        <View style={styles.brandText}>
          <Text variant="heading">Sammy&apos;s Boutique</Text>
          <Text tone="secondary">Nail supplies, delivered.</Text>
        </View>
      </Card>

      <Text variant="label" tone="secondary">
        SHOP
      </Text>
      <Card style={styles.group}>
        <Button
          label="Receipt details"
          variant="secondary"
          onPress={() => router.push("/receipt-settings")}
        />
        <Button
          label="Opening stock count"
          variant="secondary"
          onPress={() => router.push("/opening-stock")}
        />
        <Button label="Customers" variant="secondary" onPress={() => router.push("/customers")} />
        <Button
          label="Lay-bys & credit"
          variant="secondary"
          onPress={() => router.push("/accounts")}
        />
        <Button label="Suppliers" variant="secondary" onPress={() => router.push("/suppliers")} />
        <Button label="Expenses" variant="secondary" onPress={() => router.push("/expenses")} />
        <Button
          label="Exchange rate (rand per $1)"
          variant="secondary"
          onPress={() => router.push("/exchange-rate")}
        />
      </Card>

      <Text variant="label" tone="secondary">
        SECURITY
      </Text>
      <Card style={styles.group}>
        {canUseBiometrics ? (
          <View style={styles.settingRow}>
            <Text style={styles.flex}>Unlock with fingerprint or face</Text>
            <Switch
              accessibilityLabel="Unlock with fingerprint or face"
              value={bioOn}
              trackColor={{ true: semantic.primary, false: semantic.borderStrong }}
              onValueChange={async (value) => {
                setBioOn(value);
                await setBiometricsEnabled(value);
              }}
            />
          </View>
        ) : null}
        <Button label="Change PIN" variant="secondary" onPress={() => router.push("/change-pin")} />
        <Button label="Lock now" variant="ghost" onPress={lock} />
      </Card>

      <Text variant="label" tone="secondary">
        BACKUP
      </Text>
      <Card style={styles.group}>
        <Text>Not connected yet. Online backup comes in a later update.</Text>
        <Text tone="secondary">
          {pending === null
            ? "…"
            : `${pending} ${pending === 1 ? "change is" : "changes are"} saved on this device, waiting to back up.`}
        </Text>
      </Card>

      <Text variant="caption" tone="secondary">
        Version {Constants.expoConfig?.version ?? "?"} · Device {device.receipt_prefix} ·{" "}
        {device.id.slice(0, 8)}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  brand: { flexDirection: "row", alignItems: "center", gap: space.md },
  brandText: { gap: space.xxs },
  group: { gap: space.sm },
  settingRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: tapTarget.min,
    gap: space.md,
  },
  flex: { flex: 1 },
});
