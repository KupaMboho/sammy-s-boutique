import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { formatUsd, formatZar, isLowStock } from "@sammys/core";
import { radius, semantic, space } from "@sammys/ui";
import { ReviewBanner } from "../../components/ReviewBanner";
import { Badge } from "../../components/ui/Badge";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { EmptyState } from "../../components/ui/EmptyState";
import { Screen } from "../../components/ui/Screen";
import { Segmented } from "../../components/ui/Segmented";
import { Text } from "../../components/ui/Text";
import { type ProductListItem, useProducts } from "../../lib/data/useProducts";

type Filter = "all" | "low";

function isLow(p: ProductListItem): boolean {
  // Lay-by goods are promised, so "low" looks at what can still be sold.
  return p.isActive && isLowStock(p.onHand - p.reserved, p.lowLevel);
}

/**
 * Every product with derived stock on hand, its low-stock and review state, and
 * the stock actions: receive, restock list, purchases, opening count.
 */
export default function StockScreen() {
  const { products, error } = useProducts();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const uncounted = products?.filter((p) => p.isActive && p.onHand === 0).length ?? 0;
  const lowCount = products?.filter(isLow).length ?? 0;
  // Stock value at average cost; products with no costed stock yet are left out, not guessed.
  const valueCents =
    products?.reduce(
      (sum, p) =>
        p.onHand > 0 && p.avgCostUsdCents !== null ? sum + p.onHand * p.avgCostUsdCents : sum,
      0,
    ) ?? 0;
  const shown = filter === "low" ? (products?.filter(isLow) ?? []) : (products ?? []);

  return (
    <Screen title="Stock" scroll={false}>
      {error ? <Banner tone="danger" title="Couldn't load products" message={error} /> : null}
      {products ? <ReviewBanner products={products} /> : null}
      <View style={styles.actions}>
        <Button label="Receive stock" onPress={() => router.push("/receive")} style={styles.flex} />
        <Button
          label={lowCount > 0 ? `Restock list (${lowCount})` : "Restock list"}
          variant="secondary"
          onPress={() => router.push("/restock")}
          style={styles.flex}
        />
      </View>
      <View style={styles.actions}>
        <Button
          label="Purchases"
          variant="secondary"
          onPress={() => router.push("/purchases")}
          style={styles.flex}
        />
        <Button
          label={uncounted > 0 ? `Opening count (${uncounted})` : "Opening count"}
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
      {products ? <Text tone="secondary">Stock at cost: {formatUsd(valueCents)}</Text> : null}
      <Segmented
        label="Show"
        options={[
          { value: "all", label: "All products" },
          { value: "low", label: `Low stock (${lowCount})` },
        ]}
        value={filter}
        onChange={setFilter}
      />
      <FlatList
        data={shown}
        keyExtractor={(p) => p.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          products ? (
            filter === "low" ? (
              <EmptyState
                title="Nothing is low"
                message="Every product is above its reorder level."
              />
            ) : (
              <EmptyState title="No products yet" message="Products you add will appear here." />
            )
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
                  {item.onHand < 0 ? (
                    <Badge tone="danger" label="Negative: recount" />
                  ) : isLow(item) ? (
                    <Badge tone="warning" label={`Low: reorder at ${item.lowLevel}`} />
                  ) : null}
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
                  {item.reserved > 0 ? (
                    <Text variant="caption" tone="secondary">
                      {item.reserved} on lay-by
                    </Text>
                  ) : null}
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
