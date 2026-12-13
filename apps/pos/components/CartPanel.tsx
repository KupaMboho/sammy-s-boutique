import { useState } from "react";
import { Modal as RNModal, Pressable, ScrollView, Text, View } from "react-native";
import { applyFlatHireDeposit, formatZar } from "@sammys/core";
import { tapTarget } from "@sammys/ui/tokens";
import { useCart } from "../lib/cart/CartContext";
import { useHirePolicy } from "../lib/hire/useHirePolicy";
import { useQuantityBreaks } from "../lib/catalogue/useQuantityBreaks";

/**
 * ADR-006: below 600dp the cart can't stay a persistent side panel — it
 * collapses to a bottom bar (item count + total) that expands to a full-
 * screen sheet on tap. At ≥600dp it's the persistent side panel, unchanged.
 */
export function CartPanel({
  isTablet,
  onCheckout,
  onPark,
  onReserve,
  onLayBuy,
}: {
  readonly isTablet: boolean;
  readonly onCheckout: () => void;
  readonly onPark: () => void;
  readonly onReserve: () => void;
  readonly onLayBuy: () => void;
}) {
  const { lines, totals, incrementLine, removeLine, clear } = useCart();
  const { policy: hirePolicy } = useHirePolicy();
  const breakHintFor = useQuantityBreaks();
  // One flat deposit for the whole hire agreement (ADR-011), not a sum of each
  // line's own deposit — matches the figure actually charged at checkout
  // (apps/pos/app/index.tsx, packages/core's applyFlatHireDeposit).
  const flatDepositCents = lines.some((line) => line.kind === "hire") ? (hirePolicy?.default_deposit_cents ?? 0) : 0;
  const adjustedTotals = applyFlatHireDeposit(totals, flatDepositCents);
  // A lay-buy is a sale paid off over time. A hire is a gown that comes back,
  // with its own deposit, agreement and return date — none of which a lay-buy
  // carries, so a hire line put on one would leave the shop as a sale and
  // never be chased for return.
  const hasNonSaleLine = lines.some((line) => line.kind !== undefined && line.kind !== "sale");
  const [expanded, setExpanded] = useState(false);
  const itemCount = lines.reduce((sum, line) => sum + line.qty, 0);

  function withCollapse(action: () => void) {
    return () => {
      setExpanded(false);
      action();
    };
  }

  const lineList =
    lines.length === 0 ? (
      <View className="items-center p-lg">
        <Text className="text-sm text-neutral-400">Tap a product to add it</Text>
      </View>
    ) : (
      <ScrollView style={isTablet ? { maxHeight: 400 } : undefined} className={isTablet ? undefined : "flex-1"}>
        {lines.map((line) => (
          <View key={line.key} className="flex-row items-center justify-between border-b border-neutral-50 px-md py-sm">
            <View className="flex-1">
              <View className="flex-row items-center gap-xs">
                {line.kind === "hire" && (
                  <View className="rounded bg-navy-100 px-xs">
                    <Text className="text-xs font-semibold uppercase text-navy-700">Hire</Text>
                  </View>
                )}
                <Text className="flex-1 text-sm text-neutral-900" numberOfLines={1}>
                  {line.description}
                </Text>
              </View>
              <Text className="text-xs text-neutral-500">{formatZar(line.unitPriceCents)} each</Text>
              {/* A bulk discount is never applied silently (§8.6): the cashier
                  sees the unit price it drops to and what the line saves, and
                  sees how close the next break is while there is still time to
                  offer it to the customer. */}
              {(() => {
                // A fee has no variant, so no quantity break can apply to it.
                const hint =
                  line.variantId === null
                    ? null
                    : breakHintFor(line.variantId, line.qty, line.unitPriceCents);
                if (hint === null) return null;
                return (
                  <>
                    {hint.active !== null && (
                      <Text className="text-xs font-medium text-success-fg">
                        {hint.active.minQty}+ price {formatZar(hint.active.unitPriceCents)} each — saves{" "}
                        {formatZar((line.unitPriceCents - hint.active.unitPriceCents) * line.qty)} at checkout
                      </Text>
                    )}
                    {hint.active === null && hint.next !== null && (
                      <Text className="text-xs text-navy-700">
                        Add {hint.next.moreNeeded} more for {formatZar(hint.next.unitPriceCents)} each
                      </Text>
                    )}
                  </>
                );
              })()}
            </View>
            <View className="flex-row items-center gap-sm">
              <Pressable
                onPress={() => incrementLine(line.key, -1)}
                style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}
                className="rounded-full bg-neutral-100 active:bg-neutral-200"
              >
                <Text className="text-base font-medium text-neutral-700">−</Text>
              </Pressable>
              <Text className="w-6 text-center text-sm font-medium tabular-nums">{line.qty}</Text>
              <Pressable
                onPress={() => incrementLine(line.key, 1)}
                style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}
                className="rounded-full bg-neutral-100 active:bg-neutral-200"
              >
                <Text className="text-base font-medium text-neutral-700">+</Text>
              </Pressable>
              <Pressable
                onPress={() => removeLine(line.key)}
                style={{ minWidth: tapTarget.web, minHeight: tapTarget.web, alignItems: "center", justifyContent: "center" }}
              >
                <Text className="text-xs text-danger-fg">Remove</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </ScrollView>
    );

  const summary = (
    <View className="border-t border-neutral-100 p-md">
      <View className="flex-row justify-between">
        <Text className="text-sm text-neutral-600">Subtotal</Text>
        <Text className="text-sm text-neutral-900">{formatZar(totals.subtotalCents)}</Text>
      </View>
      {totals.taxCents > 0 && (
        <View className="mt-xs flex-row justify-between">
          <Text className="text-sm text-neutral-600">Tax</Text>
          <Text className="text-sm text-neutral-900">{formatZar(totals.taxCents)}</Text>
        </View>
      )}
      {flatDepositCents > 0 && (
        <View className="mt-xs flex-row justify-between">
          <Text className="text-sm text-neutral-600">Deposit</Text>
          <Text className="text-sm text-neutral-900">{formatZar(flatDepositCents)}</Text>
        </View>
      )}
      <View className="mt-sm flex-row justify-between">
        <Text className="text-lg font-semibold text-neutral-900">Total</Text>
        <Text className="text-2xl font-bold text-neutral-900">{formatZar(adjustedTotals.totalCents)}</Text>
      </View>

      {/* Two rows, not three-across.
      
          The panel is w-80 (320px) and loses 32px to its own padding, so three
          buttons plus two gaps left the flex-1 pair about 98px each — and
          "Reserve for later" needs ~110px at text-sm. It wrapped to two lines
          inside a 56px button, which is what looked broken. Two per row gives
          each about 140px, which the longest label clears with room to spare.
      
          Clear keeps the full width of its own row rather than being squeezed
          in beside them: it is the destructive one, and a cramped target next
          to "Park sale" is the wrong thing to mis-tap. */}
      <View className="mt-md flex-row gap-sm">
        <Pressable
          onPress={withCollapse(onPark)}
          disabled={lines.length === 0}
          className="flex-1 items-center justify-center rounded-md border border-neutral-300 px-sm py-sm disabled:opacity-40"
          style={{ minHeight: tapTarget.pos }}
        >
          <Text className="text-sm font-medium text-neutral-700" numberOfLines={1}>
            Park sale
          </Text>
        </Pressable>
        <Pressable
          onPress={withCollapse(onReserve)}
          disabled={lines.length === 0}
          className="flex-1 items-center justify-center rounded-md border border-neutral-300 px-sm py-sm disabled:opacity-40"
          style={{ minHeight: tapTarget.pos }}
        >
          <Text className="text-sm font-medium text-neutral-700" numberOfLines={1}>
            Reserve for later
          </Text>
        </Pressable>
      </View>

      <Pressable
        onPress={withCollapse(onLayBuy)}
        disabled={lines.length === 0 || hasNonSaleLine}
        className="mt-sm items-center justify-center rounded-md border border-neutral-300 px-md py-sm disabled:opacity-40"
        style={{ minHeight: tapTarget.pos }}
      >
        <Text className="text-sm font-medium text-neutral-700" numberOfLines={1}>
          Lay-buy
        </Text>
      </Pressable>
      {hasNonSaleLine && (
        <Text className="mt-xs text-center text-xs text-neutral-500">
          A hire cannot go on a lay-buy — ring it up separately.
        </Text>
      )}

      <Pressable
        onPress={() => clear()}
        disabled={lines.length === 0}
        className="mt-sm items-center justify-center rounded-md border border-neutral-300 px-md py-sm disabled:opacity-40"
        style={{ minHeight: tapTarget.pos }}
      >
        <Text className="text-sm font-medium text-danger-fg" numberOfLines={1}>
          Clear
        </Text>
      </Pressable>

      <Pressable
        onPress={withCollapse(onCheckout)}
        disabled={lines.length === 0}
        className="mt-md items-center justify-center rounded-md bg-navy-500 py-md active:bg-navy-600 disabled:opacity-40"
        style={{ minHeight: tapTarget.posPrimary }}
      >
        <Text className="text-lg font-semibold text-white">Checkout</Text>
      </Pressable>
    </View>
  );

  if (isTablet) {
    return (
      <View className="w-80 border-l border-neutral-200 bg-white">
        <View className="border-b border-neutral-100 p-md">
          <Text className="text-sm font-semibold text-neutral-900">Cart</Text>
        </View>
        {lineList}
        {summary}
      </View>
    );
  }

  return (
    <>
      <Pressable
        onPress={() => lines.length > 0 && setExpanded(true)}
        disabled={lines.length === 0}
        className="flex-row items-center justify-between border-t border-neutral-200 bg-white px-md active:bg-neutral-50"
        style={{ minHeight: tapTarget.posPrimary }}
      >
        <View>
          <Text className="text-sm font-medium text-neutral-900">
            {itemCount === 0 ? "Cart is empty" : `${itemCount} item${itemCount === 1 ? "" : "s"} in cart`}
          </Text>
          {itemCount > 0 && <Text className="text-xs text-neutral-500">Tap to view</Text>}
        </View>
        <Text className="text-lg font-bold text-neutral-900">{formatZar(adjustedTotals.totalCents)}</Text>
      </Pressable>

      <RNModal visible={expanded} animationType="slide" onRequestClose={() => setExpanded(false)}>
        <View className="flex-1 bg-white">
          <View className="flex-row items-center justify-between border-b border-neutral-100 p-md">
            <Text className="text-lg font-semibold text-neutral-900">Cart</Text>
            <Pressable
              onPress={() => setExpanded(false)}
              style={{ minWidth: tapTarget.web, minHeight: tapTarget.web, alignItems: "center", justifyContent: "center" }}
            >
              <Text className="text-neutral-500">✕</Text>
            </Pressable>
          </View>
          {lineList}
          {summary}
        </View>
      </RNModal>
    </>
  );
}
