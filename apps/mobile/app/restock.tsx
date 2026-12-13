import {
  type RestockList,
  buildRestockList,
  formatShortDate,
  formatZar,
  restockText,
} from "@sammys/core";
import { Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { radius, semantic, space, tapTarget } from "@sammys/ui";
import { MoneyRow } from "../components/MoneyRow";
import { Banner } from "../components/ui/Banner";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { Screen } from "../components/ui/Screen";
import { Text } from "../components/ui/Text";
import { useApp } from "../lib/AppProvider";
import { sendWhatsAppText } from "../lib/receipts/share";
import { loadBusiness } from "../lib/sales/loadSale";
import { loadRestockCandidates } from "../lib/stock/adjust";
import { type Supplier, listSuppliers } from "../lib/suppliers/suppliers";

/** What to reorder, as a message for the supplier. */
export default function RestockScreen() {
  const { repo } = useApp();
  const [list, setList] = useState<RestockList | null>(null);
  const [businessName, setBusinessName] = useState("Sammy's Boutique");
  const [suppliers, setSuppliers] = useState<readonly Supplier[]>([]);
  const [to, setTo] = useState<Supplier | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        setList(buildRestockList(await loadRestockCandidates(repo)));
        setBusinessName((await loadBusiness(repo)).name);
        const found = await listSuppliers(repo);
        setSuppliers(found);
        if (found.length === 1) setTo(found[0]!);
      })().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, [repo]),
  );

  const send = async () => {
    if (!list) return;
    setError(null);
    try {
      await sendWhatsAppText(
        restockText(list, businessName, formatShortDate(new Date().toISOString())),
        to?.phone ?? null,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: "Restock list" }} />
      <Text tone="secondary">
        Everything at or below its reorder level (set per product, otherwise the shop default).
        Packs are the fewest that bring stock back above the level.
      </Text>
      {error ? <Banner tone="danger" title={error} /> : null}
      {list && list.items.length === 0 ? (
        <EmptyState title="Nothing to reorder" message="Every product is above its level." />
      ) : null}
      {list?.items.map((item) => (
        <Card key={`${item.name}-${item.variant ?? ""}`} style={styles.card}>
          <View style={styles.row}>
            <View style={styles.flex}>
              <Text variant="heading">
                {item.name}
                {item.variant ? ` (${item.variant})` : ""}
              </Text>
              <Text variant="caption" tone="secondary">
                {item.onHand} on hand · level {item.level}
              </Text>
            </View>
            <View style={styles.right}>
              <Text variant="heading">
                {item.packSize > 1 ? `${item.packs} × ${item.packSize}` : `${item.units}`}
              </Text>
              <Text variant="caption" tone="secondary">
                {item.estimateZarCents !== null ? formatZar(item.estimateZarCents) : "no price"}
              </Text>
            </View>
          </View>
        </Card>
      ))}
      {list && list.items.length > 0 ? (
        <>
          <Card>
            <MoneyRow label="Estimated" value={formatZar(list.estimateZarCents)} strong />
            {list.unknownCostCount > 0 ? (
              <Text variant="caption" tone="secondary">
                Leaves out {list.unknownCostCount} without a supplier price
              </Text>
            ) : null}
          </Card>
          {suppliers.length > 0 ? (
            <View style={styles.chips}>
              {suppliers.map((s) => {
                const on = s.id === to?.id;
                return (
                  <Pressable
                    key={s.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    onPress={() => setTo(on ? null : s)}
                    style={[styles.chip, on && styles.chipOn]}
                  >
                    <Text variant="label" tone={on ? "inverse" : "primary"}>
                      To {s.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <Button
            label={to?.phone ? `Send to ${to.name} on WhatsApp` : "Send on WhatsApp"}
            size="large"
            onPress={send}
          />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.xs },
  row: { flexDirection: "row", gap: space.md },
  flex: { flex: 1, gap: space.xxs },
  right: { alignItems: "flex-end" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: {
    minHeight: tapTarget.min,
    paddingHorizontal: space.md,
    justifyContent: "center",
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: semantic.border,
    backgroundColor: semantic.surface,
  },
  chipOn: { backgroundColor: semantic.secondary, borderColor: semantic.secondary },
});
