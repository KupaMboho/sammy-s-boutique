import { formatRate, formatZar } from "@sammys/core";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { radius, semantic, space, tapTarget } from "@sammys/ui";
import { Badge } from "../components/ui/Badge";
import { Banner } from "../components/ui/Banner";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { Screen } from "../components/ui/Screen";
import { Text } from "../components/ui/Text";
import { useApp } from "../lib/AppProvider";
import { type PurchaseListItem, listPurchases } from "../lib/purchases/purchases";

export default function PurchasesScreen() {
  const { repo } = useApp();
  const router = useRouter();
  const [rows, setRows] = useState<readonly PurchaseListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      listPurchases(repo)
        .then(setRows)
        .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, [repo]),
  );

  return (
    <Screen scroll={false}>
      <Stack.Screen options={{ headerShown: true, title: "Stock received" }} />
      {error ? <Banner tone="danger" title="Couldn't load purchases" message={error} /> : null}
      <Button label="Receive stock" onPress={() => router.push("/receive")} />
      <FlatList
        data={rows ?? []}
        keyExtractor={(p) => p.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          rows ? (
            <EmptyState title="Nothing received yet" message="Purchases you enter appear here." />
          ) : undefined
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/purchase/${item.id}`)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <View style={styles.flex}>
              <Text variant="heading">{item.supplierName ?? "Purchase"}</Text>
              <Text variant="caption" tone="secondary">
                {item.purchasedOn} · {item.units} units · R{formatRate(item.zarPerUsdE4)}/$
              </Text>
              {item.status === "voided" ? <Badge tone="danger" label="Voided" /> : null}
            </View>
            <Text variant="heading">{formatZar(item.landedTotalZarCents)}</Text>
          </Pressable>
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.sm, paddingBottom: space.xl },
  flex: { flex: 1, gap: space.xs },
  row: {
    minHeight: tapTarget.primary,
    flexDirection: "row",
    gap: space.md,
    padding: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: semantic.border,
    backgroundColor: semantic.surfaceRaised,
  },
  pressed: { backgroundColor: semantic.primarySoft },
});
