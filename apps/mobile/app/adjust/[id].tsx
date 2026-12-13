import {
  ADJUSTMENT_KINDS,
  ADJUSTMENT_LABELS,
  type AdjustmentKind,
  formatReceiptDate,
} from "@sammys/core";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { space } from "@sammys/ui";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Screen } from "../../components/ui/Screen";
import { Segmented } from "../../components/ui/Segmented";
import { Text } from "../../components/ui/Text";
import { TextField } from "../../components/ui/TextField";
import { useApp } from "../../lib/AppProvider";
import { loadProduct } from "../../lib/products/saveProduct";
import {
  type MovementHistoryItem,
  adjustStock,
  movementHistory,
  productOnHand,
} from "../../lib/stock/adjust";

const TYPE_LABELS: Record<string, string> = {
  opening: "Opening count",
  purchase: "Received",
  sale: "Sold",
  refund: "Refund back in",
  void: "Void back in",
  purchase_void: "Purchase voided",
  layby_reserve: "Lay-by reserved",
  layby_release: "Lay-by released",
  ...ADJUSTMENT_LABELS,
};

/** Recount, or take out damaged / expired / used items. With the product's history. */
export default function AdjustScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { repo, writeContext } = useApp();
  const [name, setName] = useState("");
  const [history, setHistory] = useState<readonly MovementHistoryItem[]>([]);
  const [onHand, setOnHand] = useState(0);
  const [kind, setKind] = useState<AdjustmentKind>("adjust_count");
  const [entered, setEntered] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ tone: "info" | "danger"; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    const product = await loadProduct(repo, id);
    setName(product?.name ?? "");
    setHistory(await movementHistory(repo, id, 50));
    setOnHand(await productOnHand(repo, id));
  }, [repo, id]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const save = async () => {
    if (!id) return;
    const n = Number(entered);
    if (!/^\d+$/.test(entered.trim())) {
      setMessage({ tone: "danger", text: "Enter a whole number" });
      return;
    }
    try {
      const delta = await adjustStock(repo, writeContext(), {
        productId: id,
        kind,
        entered: n,
        note,
      });
      setMessage({
        tone: "info",
        text: `Saved: ${delta > 0 ? "+" : ""}${delta}. Now ${onHand + delta} on hand.`,
      });
      setEntered("");
      setNote("");
      await load();
    } catch (e) {
      setMessage({ tone: "danger", text: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: `Adjust: ${name}` }} />
      <Card style={styles.card}>
        <Text tone="secondary">The app thinks you have</Text>
        <Text variant="display">{onHand}</Text>
      </Card>
      <Segmented
        label="What happened"
        value={kind}
        onChange={(k) => {
          setKind(k);
          setMessage(null);
        }}
        options={ADJUSTMENT_KINDS.map((k) => ({ value: k, label: ADJUSTMENT_LABELS[k] }))}
      />
      <TextField
        label={kind === "adjust_count" ? "How many you counted" : "How many to take out"}
        value={entered}
        onChangeText={setEntered}
        keyboardType="number-pad"
      />
      <TextField
        label="Note (optional)"
        value={note}
        onChangeText={setNote}
        placeholder="e.g. Bottle cracked"
      />
      {message ? <Banner tone={message.tone} title={message.text} /> : null}
      <Button label="Save" size="large" disabled={entered.trim() === ""} onPress={save} />

      <Text variant="label" tone="secondary">
        HISTORY
      </Text>
      {history.length === 0 ? <Text tone="secondary">No movements yet.</Text> : null}
      {history.map((h) => (
        <View key={h.id} style={styles.historyRow}>
          <View style={styles.flex}>
            <Text>{TYPE_LABELS[h.type] ?? h.type}</Text>
            <Text variant="caption" tone="secondary">
              {formatReceiptDate(h.occurredAt)}
              {h.reason && h.reason !== TYPE_LABELS[h.type] ? ` · ${h.reason}` : ""}
            </Text>
          </View>
          <Text variant="heading">
            {h.qty > 0 ? "+" : ""}
            {h.qty}
          </Text>
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: "center", gap: space.xs },
  historyRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  flex: { flex: 1 },
});
