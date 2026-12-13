import { formatRate, formatUsd, parseRate, usdToZarCents, formatZar } from "@sammys/core";
import { Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { space } from "@sammys/ui";
import { Banner } from "../components/ui/Banner";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Screen } from "../components/ui/Screen";
import { Text } from "../components/ui/Text";
import { TextField } from "../components/ui/TextField";
import { useApp } from "../lib/AppProvider";
import {
  type RateHistoryItem,
  loadDefaultRate,
  rateHistory,
  setDefaultRate,
  todayInHarare,
} from "../lib/settings/fx";

/** The rand-per-dollar rate new purchases start from, with its history. */
export default function ExchangeRateScreen() {
  const { repo, writeContext } = useApp();
  const [current, setCurrent] = useState<number | null>(null);
  const [history, setHistory] = useState<readonly RateHistoryItem[]>([]);
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ tone: "info" | "danger"; text: string } | null>(null);

  const load = useCallback(async () => {
    setCurrent(await loadDefaultRate(repo));
    setHistory(await rateHistory(repo));
  }, [repo]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const save = async () => {
    try {
      const rate = parseRate(text);
      await setDefaultRate(repo, writeContext(), rate, todayInHarare(), note);
      setText("");
      setNote("");
      setMessage({ tone: "info", text: `Saved: R${formatRate(rate)} per $1` });
      await load();
    } catch (e) {
      setMessage({ tone: "danger", text: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: "Exchange rate" }} />
      {current !== null ? (
        <Card style={styles.card}>
          <Text tone="secondary">Current rate</Text>
          <Text variant="display">R{formatRate(current)}</Text>
          <Text tone="secondary">
            per $1 · {formatUsd(100)} = {formatZar(usdToZarCents(100, current))}
          </Text>
        </Card>
      ) : null}
      {history.length === 0 ? (
        <Banner
          tone="warning"
          title="R18.00 is a placeholder"
          message="Set the rate you actually use. Purchases already entered keep their own rate."
        />
      ) : null}
      <TextField
        label="New rate (rand per $1)"
        value={text}
        onChangeText={setText}
        keyboardType="decimal-pad"
        placeholder="18.25"
      />
      <TextField
        label="Note (optional)"
        value={note}
        onChangeText={setNote}
        placeholder="e.g. Bank rate"
      />
      {message ? <Banner tone={message.tone} title={message.text} /> : null}
      <Button label="Save rate" size="large" disabled={text.trim() === ""} onPress={save} />

      {history.length > 0 ? (
        <Text variant="label" tone="secondary">
          HISTORY
        </Text>
      ) : null}
      {history.map((h) => (
        <View key={h.id} style={styles.row}>
          <Text style={styles.flex}>
            {h.effectiveDate}
            {h.note ? ` · ${h.note}` : ""}
          </Text>
          <Text variant="heading">R{formatRate(h.zarPerUsdE4)}</Text>
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: "center", gap: space.xs },
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
  flex: { flex: 1 },
});
