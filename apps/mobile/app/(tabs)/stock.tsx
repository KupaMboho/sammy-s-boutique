import { FlatList, StyleSheet, View } from "react-native";
import { formatUsd, formatZar } from "@sammys/core";
import { space } from "@sammys/ui";
import { ReviewBanner } from "../../components/ReviewBanner";
import { Badge } from "../../components/ui/Badge";
import { Banner } from "../../components/ui/Banner";
import { Card } from "../../components/ui/Card";
import { EmptyState } from "../../components/ui/EmptyState";
import { Screen } from "../../components/ui/Screen";
import { Text } from "../../components/ui/Text";
import { useProducts } from "../../lib/data/useProducts";

/**
 * Phase 0: every product with derived stock on hand and its review state.
 * Editing, receiving stock and adjustments arrive in Phases 1-2.
 */
export default function StockScreen() {
  const { products, error } = useProducts();

  return (
    <Screen title="Stock" scroll={false}>
      {error ? <Banner tone="danger" title="Couldn't load products" message={error} /> : null}
      {products ? <ReviewBanner products={products} /> : null}
      <FlatList
        data={products ?? []}
        keyExtractor={(p) => p.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          products ? (
            <EmptyState title="No products yet" message="Products you add will appear here." />
          ) : undefined
        }
        renderItem={({ item }) => (
          <Card>
            <View style={styles.row}>
              <View style={styles.main}>
                <Text variant="heading">{item.name}</Text>
                <Text variant="label" tone="secondary">
                  {[item.categoryName, item.variant].filter(Boolean).join(" · ")}
                </Text>
                <Text tone="secondary">
                  Sells{" "}
                  {item.sellPriceUsdCents === null
                    ? "— price to confirm"
                    : formatUsd(item.sellPriceUsdCents)}
                  {"  ·  "}Cost{" "}
                  {item.listCostZarCents === null ? "unknown" : formatZar(item.listCostZarCents)}
                  {"  ·  "}Pack of {item.packSize}
                </Text>
                {item.needsReview ? <Badge tone="warning" label="Needs checking" /> : null}
                {item.needsReview && item.reviewNote ? (
                  <Text variant="caption" tone="secondary">
                    {item.reviewNote}
                  </Text>
                ) : null}
              </View>
              <View style={styles.qty}>
                <Text variant="title" style={item.onHand < 0 ? styles.negative : undefined}>
                  {item.onHand}
                </Text>
                <Text variant="caption" tone="secondary">
                  on hand
                </Text>
              </View>
            </View>
          </Card>
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.sm, paddingBottom: space.xl },
  row: { flexDirection: "row", gap: space.md },
  main: { flex: 1, gap: space.xs },
  qty: { alignItems: "flex-end", minWidth: 56 },
  negative: { textDecorationLine: "underline" },
});
