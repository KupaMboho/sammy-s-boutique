import { type CategoryKey, formatUsd, isSellable } from "@sammys/core";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Alert, FlatList, Pressable, StyleSheet, View } from "react-native";
import { radius, semantic, space, tapTarget } from "@sammys/ui";
import { CartPanel } from "../../components/CartPanel";
import { CategoryChips } from "../../components/CategoryChips";
import { ProductThumb } from "../../components/ProductThumb";
import { ReviewBanner } from "../../components/ReviewBanner";
import { SearchField } from "../../components/SearchField";
import { Badge } from "../../components/ui/Badge";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { Screen } from "../../components/ui/Screen";
import { Text } from "../../components/ui/Text";
import { useCart } from "../../lib/cart/CartProvider";
import { qtyInCart } from "../../lib/cart/cartState";
import { filterProducts } from "../../lib/data/filterProducts";
import { type ProductListItem, useProducts } from "../../lib/data/useProducts";
import { useIsTablet } from "../../lib/useIsTablet";

/**
 * Tap a product to add it. Phone: a cart bar at the bottom opens the cart.
 * Tablet: products on the left, the cart always open on the right.
 */
export default function SellScreen() {
  const { products, error } = useProducts();
  const { cart, totals, dispatch } = useCart();
  const router = useRouter();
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

  const add = (product: ProductListItem) => {
    if (!isSellable(product) || product.sellPriceUsdCents === null) {
      Alert.alert(
        "Price to confirm",
        `${product.name} has no sell price yet. Set one before selling it.`,
        [
          { text: "Not now", style: "cancel" },
          { text: "Set price", onPress: () => router.push(`/product/${product.id}`) },
        ],
      );
      return;
    }
    dispatch({
      type: "add",
      product: {
        productId: product.id,
        name: product.variant ? `${product.name} (${product.variant})` : product.name,
        unitPriceCents: product.sellPriceUsdCents,
        multiBuy: product.multiBuy
          ? {
              id: product.multiBuy.id,
              qty: product.multiBuy.qty,
              priceUsdCents: product.multiBuy.priceUsdCents,
            }
          : null,
      },
    });
  };

  const catalogue = (
    <View style={styles.fill}>
      {error ? <Banner tone="danger" title="Couldn't load products" message={error} /> : null}
      {products ? <ReviewBanner products={products} /> : null}
      <SearchField value={query} onChange={setQuery} />
      <CategoryChips selected={category} onSelect={setCategory} />
      <FlatList
        key={isTablet ? "grid" : "list"}
        data={visible}
        numColumns={isTablet ? 2 : 1}
        keyExtractor={(p) => p.id}
        columnWrapperStyle={isTablet ? styles.gridRow : undefined}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          products ? (
            <EmptyState
              title="No products found"
              message={query ? "Try a different search." : "Nothing in this category yet."}
            />
          ) : undefined
        }
        renderItem={({ item }) => {
          const sellable = isSellable(item);
          const inCart = qtyInCart(cart, item.id);
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.name}${sellable ? `, ${formatUsd(item.sellPriceUsdCents ?? 0)}` : ", price to confirm"}${inCart ? `, ${inCart} in cart` : ""}`}
              accessibilityHint={
                sellable ? "Adds one to the cart" : "Opens the product to set a price"
              }
              onPress={() => add(item)}
              style={({ pressed }) => [
                styles.tile,
                isTablet && styles.gridCell,
                inCart > 0 && styles.tileInCart,
                pressed && styles.tilePressed,
              ]}
            >
              <View style={styles.tileTop}>
                <ProductThumb name={item.name} imageId={item.imageId} />
                <Text variant="heading" numberOfLines={2} style={styles.flex}>
                  {item.name}
                </Text>
                {inCart > 0 ? (
                  <View style={styles.qtyBubble}>
                    <Text variant="label" tone="inverse">
                      {inCart}
                    </Text>
                  </View>
                ) : null}
              </View>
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
              {item.onHand < 0 ? <Badge tone="warning" label="Negative stock: recount" /> : null}
            </Pressable>
          );
        }}
      />
    </View>
  );

  if (isTablet) {
    return (
      <Screen title="Sell" scroll={false}>
        <View style={styles.split}>
          <View style={styles.left}>{catalogue}</View>
          <View style={styles.right}>
            <Text variant="heading" accessibilityRole="header">
              Cart
            </Text>
            <CartPanel />
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <Screen title="Sell" scroll={false}>
      {catalogue}
      {cart.items.length > 0 ? (
        <Button
          size="large"
          label={`View cart · ${totals.itemCount} ${totals.itemCount === 1 ? "item" : "items"} · ${formatUsd(totals.totalCents)}`}
          onPress={() => router.push("/cart")}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, gap: space.md },
  flex: { flex: 1 },
  split: { flex: 1, flexDirection: "row", gap: space.lg },
  left: { flex: 3 },
  right: {
    flex: 2,
    gap: space.sm,
    paddingLeft: space.lg,
    borderLeftWidth: 1,
    borderLeftColor: semantic.border,
  },
  list: { gap: space.sm, paddingBottom: space.xl },
  gridRow: { gap: space.sm },
  gridCell: { flex: 1 / 2 },
  tile: {
    minHeight: tapTarget.primary,
    gap: space.xs,
    padding: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: semantic.border,
    backgroundColor: semantic.surfaceRaised,
  },
  tileInCart: { borderColor: semantic.primary, borderWidth: 2 },
  // Border, not blush fill: the fuchsia price would drop below AA on blush.
  tilePressed: { borderColor: semantic.primary, borderWidth: 2 },
  tileTop: { flexDirection: "row", gap: space.sm, alignItems: "flex-start" },
  qtyBubble: {
    minWidth: 28,
    height: 28,
    paddingHorizontal: space.xs,
    borderRadius: radius.full,
    backgroundColor: semantic.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  priceRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    flexWrap: "wrap",
  },
});
