import { formatShortDate, formatUsd, isIsoDate, parseAmountToCents } from "@sammys/core";
import { Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { space } from "@sammys/ui";
import { MoneyRow } from "../components/MoneyRow";
import { Banner } from "../components/ui/Banner";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Screen } from "../components/ui/Screen";
import { Text } from "../components/ui/Text";
import { TextField } from "../components/ui/TextField";
import { useApp } from "../lib/AppProvider";
import {
  type CashUp,
  loadCashUp,
  loadExpectedCash,
  recentCashUps,
  saveCashUp,
} from "../lib/reports/cashUp";
import { todayInHarare } from "../lib/settings/fx";

function varianceText(cents: number): string {
  if (cents === 0) return "Exactly right";
  return cents > 0 ? `${formatUsd(cents)} over` : `${formatUsd(-cents)} short`;
}

/** End of day: count the cash and compare it with what the sales say. */
export default function CashUpScreen() {
  const { repo, writeContext } = useApp();
  const [date, setDate] = useState(todayInHarare());
  const [expected, setExpected] = useState<number | null>(null);
  const [saved, setSaved] = useState<CashUp | null>(null);
  const [history, setHistory] = useState<readonly CashUp[]>([]);
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isIsoDate(date)) return;
    const [e, s, h] = await Promise.all([
      loadExpectedCash(repo, date),
      loadCashUp(repo, date),
      recentCashUps(repo),
    ]);
    setExpected(e);
    setSaved(s);
    setHistory(h);
  }, [repo, date]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const save = async () => {
    try {
      if (!isIsoDate(date)) throw new Error("Enter the date as YYYY-MM-DD");
      const cents = parseAmountToCents(counted);
      await saveCashUp(repo, writeContext(), { date, countedCents: cents, note });
      setCounted("");
      setNote("");
      setError(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: "Cash-up" }} />
      <TextField
        label="Day"
        value={date}
        onChangeText={(t) => setDate(t.trim())}
        hint="Today, or an earlier day as YYYY-MM-DD"
      />
      {expected !== null && isIsoDate(date) ? (
        <Card style={styles.card}>
          <Text tone="secondary">Cash you should have from sales</Text>
          <Text variant="display">{formatUsd(expected)}</Text>
          <Text variant="caption" tone="secondary">
            Cash taken (after change) minus cash refunds. Leave out any float you started with.
          </Text>
        </Card>
      ) : null}
      {saved ? (
        <Banner
          tone={saved.varianceCents === 0 ? "info" : "warning"}
          title={`Counted ${formatUsd(saved.countedCents)}: ${varianceText(saved.varianceCents)}`}
          message={saved.note ?? "Count again to replace this day's figure."}
        />
      ) : null}
      <TextField
        label="Cash you counted"
        value={counted}
        onChangeText={setCounted}
        keyboardType="decimal-pad"
        placeholder="0.00"
      />
      <TextField
        label="Note (optional)"
        value={note}
        onChangeText={setNote}
        placeholder="e.g. Paid kombi from the cash"
      />
      {error ? <Banner tone="danger" title={error} /> : null}
      <Button label="Save count" size="large" disabled={counted.trim() === ""} onPress={save} />

      {history.length > 0 ? (
        <>
          <Text variant="label" tone="secondary" accessibilityRole="header">
            RECENT COUNTS
          </Text>
          <Card style={styles.list}>
            {history.map((h) => (
              <View key={h.id}>
                <MoneyRow
                  label={formatShortDate(`${h.businessDate}T10:00:00.000Z`)}
                  value={formatUsd(h.countedCents)}
                />
                <Text variant="caption" tone="secondary">
                  Expected {formatUsd(h.expectedCents)} · {varianceText(h.varianceCents)}
                </Text>
              </View>
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: "center", gap: space.xs },
  list: { gap: space.sm },
});
