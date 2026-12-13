import { useRouter } from "expo-router";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { formatUsd, formatZar } from "@sammys/core";
import { radius, semantic, space } from "@sammys/ui";
import { ReviewBanner } from "../../components/ReviewBanner";
import { Badge } from "../../components/ui/Badge";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { EmptyState } from "../../components/ui/EmptyState";
import { Screen } from "../../components/ui/Screen";
import { Text } from "../../components/ui/Text";
import { useProducts } from "../../lib/data/useProducts";

/**
 * Every product with derived stock on hand and its review state. Tap one to edit
 * it. Receiving stock and adjustments arrive in Phase 2.
 */
export default function StockScreen() {
  const { products, error } = useProducts();
  const router = useRouter();
  const uncounted = products?.filter((p) => p.isActive && p.onHand === 0).length ?? 0;

  return (
    <Screen title="Stock" scroll={false}>
      {error ? <Banner tone="danger" title="Couldn't load products" message={error} /> : null}
      {products ? <ReviewBanner products={products} /> : null}
      <View style={styles.actions}>
        <Button
          label={uncounted > 0 ? `Opening count (${uncounted} at 0)` : "Opening count"}
          variant="secondary"
          onPress={() => router.push("/opening-stock")}
          style={styles.flex}
        />
        <Button
          label="Add product"
          variant="secondary"
          onPress={() => router.push("/product/new")}
          style={styles.flex}
        />
      </View>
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
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Edit this product"
            onPress={() => router.push(`/product/${item.id}`)}
            style={({ pressed }) => (pressed ? styles.pressed : undefined)}
          >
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
                  {!item.isActive ? <Badge tone="offline" label="Not selling" /> : null}
                  {item.onHand < 0 ? <Badge tone="danger" label="Negative: recount" /> : null}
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
          </Pressable>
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
  actions: { flexDirection: "row", gap: space.sm },
  flex: { flex: 1 },
  pressed: { borderRadius: radius.card, backgroundColor: semantic.primarySoft },
});
