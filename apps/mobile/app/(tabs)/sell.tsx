import { useMemo, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import { type CategoryKey, formatUsd } from "@sammys/core";
import { space } from "@sammys/ui";
import { CategoryChips } from "../../components/CategoryChips";
import { ReviewBanner } from "../../components/ReviewBanner";
import { SearchField } from "../../components/SearchField";
import { Banner } from "../../components/ui/Banner";
import { Card } from "../../components/ui/Card";
import { EmptyState } from "../../components/ui/EmptyState";
import { Screen } from "../../components/ui/Screen";
import { Text } from "../../components/ui/Text";
import { filterProducts } from "../../lib/data/filterProducts";
import { useProducts } from "../../lib/data/useProducts";
import { useIsTablet } from "../../lib/useIsTablet";

/**
 * Phase 0: the catalogue Sammy will sell from, with search and category filter.
 * The cart, payments and receipts arrive in Phase 1.
 */
export default function SellScreen() {
  const { products, error } = useProducts();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryKey | null>(null);
  const isTablet = useIsTablet();
  const visible = useMemo(
    () =>
      filterProducts(
        (products ?? []).filter((p) => p.isActive),
        query,
        category,
      ),
    [products, query, category],
  );

  return (
    <Screen title="Sell" scroll={false}>
      {error ? <Banner tone="danger" title="Couldn't load products" message={error} /> : null}
      {products ? <ReviewBanner products={products} /> : null}
      <SearchField value={query} onChange={setQuery} />
      <CategoryChips selected={category} onSelect={setCategory} />
      <FlatList
        key={isTablet ? "grid" : "list"}
        data={visible}
        numColumns={isTablet ? 3 : 1}
        keyExtractor={(p) => p.id}
        columnWrapperStyle={isTablet ? styles.gridRow : undefined}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          products ? (
            <EmptyState
              title="No products found"
              message={query ? "Try a different search." : "Nothing in this category yet."}
            />
          ) : undefined
        }
        renderItem={({ item }) => {
          const sellable = item.sellPriceUsdCents !== null && item.sellPriceUsdCents > 0;
          return (
            <Card style={isTablet ? styles.gridCell : undefined}>
              <View style={styles.cardBody}>
                <Text variant="heading" numberOfLines={2}>
                  {item.name}
                </Text>
                {item.variant ? <Text tone="secondary">{item.variant}</Text> : null}
                <View style={styles.priceRow}>
                  <Text variant="heading" tone={sellable ? "brand" : "secondary"}>
                    {sellable ? formatUsd(item.sellPriceUsdCents ?? 0) : "Price to confirm"}
                  </Text>
                  {item.multiBuy ? (
                    <Text variant="label" tone="secondary">
                      {item.multiBuy.qty} for {formatUsd(item.multiBuy.priceUsdCents)}
                    </Text>
                  ) : null}
                </View>
              </View>
            </Card>
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.sm, paddingBottom: space.xl },
  gridRow: { gap: space.sm },
  gridCell: { flex: 1 / 3 },
  cardBody: { gap: space.xs },
  priceRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    flexWrap: "wrap",
  },
});
