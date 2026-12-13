import { type DiscountInput, formatUsd } from "@sammys/core";
import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { radius, semantic, space, tapTarget } from "@sammys/ui";
import { useCart } from "../lib/cart/CartProvider";
import { CustomerSheet } from "./CustomerSheet";
import { DiscountSheet } from "./DiscountSheet";
import { MoneyRow } from "./MoneyRow";
import { Stepper } from "./Stepper";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";
import { Text } from "./ui/Text";
import { TextField } from "./ui/TextField";

function describeDiscount(d: DiscountInput): string {
  return d.kind === "amount" ? `${formatUsd(d.amountCents)} off` : `${d.basisPoints / 100}% off`;
}

/**
 * The cart: quantities, discounts, customer, where the sale happened, and the
 * totals from core. "Charge" goes to payment.
 */
export function CartPanel() {
  const { cart, totals, dispatch } = useCart();
  const router = useRouter();
  const [discountFor, setDiscountFor] = useState<string | "cart" | null>(null);
  const [pickingCustomer, setPickingCustomer] = useState(false);

  const editingItem =
    discountFor && discountFor !== "cart"
      ? cart.items.find((i) => i.productId === discountFor)
      : undefined;

  if (cart.items.length === 0) {
    return (
      <View style={styles.fill}>
        <EmptyState title="Cart is empty" message="Tap a product to add it." />
      </View>
    );
  }

  return (
    <View style={styles.fill}>
      <FlatList
        data={cart.items}
        keyExtractor={(i) => i.productId}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item, index }) => {
          const priced = totals.lines[index]!;
          return (
            <View style={styles.line}>
              <View style={styles.lineTop}>
                <View style={styles.flex}>
                  <Text variant="heading" numberOfLines={2}>
                    {item.name}
                  </Text>
                  <Text variant="caption" tone="secondary">
                    {formatUsd(item.unitPriceCents)} each
                  </Text>
                </View>
                <Text variant="heading" style={styles.amount}>
                  {formatUsd(priced.displayCents)}
                </Text>
              </View>
              {priced.multibuyDiscountCents > 0 ? (
                <Text variant="caption" tone="brand">
                  {item.multiBuy?.qty} for {formatUsd(item.multiBuy?.priceUsdCents ?? 0)}: you save{" "}
                  {formatUsd(priced.multibuyDiscountCents)}
                </Text>
              ) : item.multiBuy ? (
                <Text variant="caption" tone="secondary">
                  {item.multiBuy.qty} for {formatUsd(item.multiBuy.priceUsdCents)}
                </Text>
              ) : null}
              <View style={styles.lineBottom}>
                <Stepper
                  label={item.name}
                  value={item.qty}
                  onChange={(qty) => dispatch({ type: "setQty", productId: item.productId, qty })}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Discount on ${item.name}`}
                  onPress={() => setDiscountFor(item.productId)}
                  style={styles.link}
                >
                  <Text variant="label" tone="brand">
                    {item.lineDiscount
                      ? `${describeDiscount(item.lineDiscount)} (−${formatUsd(priced.lineDiscountCents)})`
                      : "Discount"}
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        }}
        ListFooterComponent={
          <View style={styles.footer}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setPickingCustomer(true)}
              style={styles.field}
            >
              <Text variant="label" tone="secondary">
                Customer
              </Text>
              <Text variant="body">
                {cart.customer
                  ? `${cart.customer.name}${cart.customer.phone ? ` · ${cart.customer.phone}` : ""}`
                  : "Walk-in (tap to add)"}
              </Text>
            </Pressable>
            {cart.customer ? (
              <Button
                label="Remove customer"
                variant="ghost"
                onPress={() => dispatch({ type: "customer", customer: null })}
              />
            ) : null}
            <TextField
              label="Where (optional)"
              value={cart.locationNote}
              onChangeText={(note) => dispatch({ type: "location", note })}
              placeholder="e.g. Glow Nails, Avondale"
            />
          </View>
        }
      />

      <View style={styles.totals}>
        {totals.multibuyDiscountCents > 0 ? (
          <MoneyRow
            label="Multi-buy savings"
            value={`−${formatUsd(totals.multibuyDiscountCents)}`}
          />
        ) : null}
        {totals.lineDiscountCents > 0 ? (
          <MoneyRow label="Item discounts" value={`−${formatUsd(totals.lineDiscountCents)}`} />
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            cart.cartDiscount
              ? `Cart discount ${describeDiscount(cart.cartDiscount)}. Change`
              : "Add a discount to the whole sale"
          }
          onPress={() => setDiscountFor("cart")}
          style={styles.cartDiscount}
        >
          {cart.cartDiscount ? (
            <MoneyRow
              label={`Discount (${describeDiscount(cart.cartDiscount)})`}
              value={`−${formatUsd(totals.cartDiscountCents)}`}
            />
          ) : (
            <Text variant="label" tone="brand">
              + Discount on whole sale
            </Text>
          )}
        </Pressable>
        <MoneyRow
          label={`Total · ${totals.itemCount} ${totals.itemCount === 1 ? "item" : "items"}`}
          value={formatUsd(totals.totalCents)}
          strong
        />
        <Button
          label={`Charge ${formatUsd(totals.totalCents)}`}
          size="large"
          onPress={() => router.push("/checkout")}
        />
      </View>

      <DiscountSheet
        visible={discountFor !== null}
        title={editingItem ? `Discount: ${editingItem.name}` : "Discount on whole sale"}
        current={editingItem ? editingItem.lineDiscount : cart.cartDiscount}
        onClose={() => setDiscountFor(null)}
        onApply={(discount) => {
          if (editingItem) {
            dispatch({ type: "lineDiscount", productId: editingItem.productId, discount });
          } else {
            dispatch({ type: "cartDiscount", discount });
          }
          setDiscountFor(null);
        }}
      />
      <CustomerSheet
        visible={pickingCustomer}
        onClose={() => setPickingCustomer(false)}
        onPick={(customer) => {
          dispatch({ type: "customer", customer });
          setPickingCustomer(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1 },
  list: { gap: space.sm, paddingBottom: space.md },
  line: {
    gap: space.xs,
    padding: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: semantic.border,
    backgroundColor: semantic.surfaceRaised,
  },
  lineTop: { flexDirection: "row", gap: space.sm },
  lineBottom: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: space.xs,
  },
  amount: { fontVariant: ["tabular-nums"] },
  link: { minHeight: tapTarget.min, justifyContent: "center", paddingHorizontal: space.sm },
  footer: { gap: space.sm, marginTop: space.sm },
  field: {
    minHeight: tapTarget.min,
    padding: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: semantic.borderStrong,
    gap: space.xxs,
  },
  totals: {
    gap: space.sm,
    paddingTop: space.md,
    borderTopWidth: 1,
    borderTopColor: semantic.border,
  },
  cartDiscount: { minHeight: tapTarget.min, justifyContent: "center" },
});
