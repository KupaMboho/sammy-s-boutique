import { SALE_STATUS_LABELS, type SaleStatus, formatReceiptDate, formatUsd } from "@sammys/core";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { radius, semantic, space, tapTarget } from "@sammys/ui";
import { Badge } from "../../components/ui/Badge";
import { Banner } from "../../components/ui/Banner";
import { EmptyState } from "../../components/ui/EmptyState";
import { Screen } from "../../components/ui/Screen";
import { Text } from "../../components/ui/Text";
import { useApp } from "../../lib/AppProvider";
import { type SaleListItem, listSales } from "../../lib/sales/listSales";

const STATUS_TONE: Partial<Record<SaleStatus, "danger" | "warning" | "info">> = {
  voided: "danger",
  refunded: "warning",
  partially_refunded: "warning",
};

/** Recent sales, newest first. Tap one to resend its receipt, void it or refund it. */
export default function SalesScreen() {
  const { repo } = useApp();
  const router = useRouter();
  const [sales, setSales] = useState<readonly SaleListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      listSales(repo)
        .then((rows) => {
          setSales(rows);
          setError(null);
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, [repo]),
  );

  return (
    <Screen title="Sales" scroll={false}>
      {error ? <Banner tone="danger" title="Couldn't load sales" message={error} /> : null}
      <FlatList
        data={sales ?? []}
        keyExtractor={(s) => s.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          sales ? (
            <EmptyState title="No sales yet" message="Completed sales will appear here." />
          ) : undefined
        }
        renderItem={({ item }) => {
          const tone = STATUS_TONE[item.status];
          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(`/sale/${item.id}`)}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
              <View style={styles.main}>
                <Text variant="heading">
                  {item.receiptNo}
                  {item.customerName ? ` · ${item.customerName}` : ""}
                </Text>
                <Text variant="caption" tone="secondary">
                  {formatReceiptDate(item.soldAt)} · {item.itemCount}{" "}
                  {item.itemCount === 1 ? "item" : "items"}
                </Text>
                {item.kind !== "sale" ? (
                  <Badge tone="info" label={item.kind === "layby" ? "Lay-by" : "Credit"} />
                ) : null}
                {tone ? <Badge tone={tone} label={SALE_STATUS_LABELS[item.status]} /> : null}
              </View>
              <View style={styles.amounts}>
                <Text
                  variant="heading"
                  style={item.status === "voided" ? styles.struck : styles.amount}
                >
                  {formatUsd(item.totalCents)}
                </Text>
                {item.netPaidCents !== item.totalCents && item.status !== "voided" ? (
                  <Text variant="caption" tone="secondary">
                    {item.kind === "sale" ? "net" : "paid"} {formatUsd(item.netPaidCents)}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.sm, paddingBottom: space.xl },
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
  main: { flex: 1, gap: space.xs },
  amounts: { alignItems: "flex-end" },
  amount: { fontVariant: ["tabular-nums"] },
  struck: { textDecorationLine: "line-through", fontVariant: ["tabular-nums"] },
});
