import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { formatZar } from "@sammys/core";
import { tapTarget } from "@sammys/ui/tokens";
import { Modal } from "./Modal";
import { useCatalogue } from "../lib/catalogue/useCatalogue";
import type { LayBuyLine } from "../lib/orders/orderLookup";

/**
 * Changing one item on a lay-buy for another.
 *
 * The customer is allowed to change their mind (confirmed 2026-09-19). The
 * gown being held has to change with them, or the shop keeps one aside and
 * sells the one that was actually promised.
 */
export function LayBuySwapModal({
  line,
  onSwap,
  onClose,
}: {
  readonly line: LayBuyLine;
  readonly onSwap: (next: { variantId: string; description: string; unitPriceCents: number }) => void;
  readonly onClose: () => void;
}) {
  const { catalogue } = useCatalogue();
  const [query, setQuery] = useState("");

  const matches =
    query.trim().length === 0 || !catalogue
      ? []
      : catalogue.variants
          .filter((v) => v.sale_price_cents !== null)
          .map((v) => ({ v, product: catalogue.products.find((p) => p.id === v.product_id) }))
          .filter(({ product }) => product?.name.toLowerCase().includes(query.trim().toLowerCase()))
          .slice(0, 10);

  return (
    <Modal title="Change this item" onClose={onClose}>
      <Text className="text-sm text-neutral-600">
        Currently held: <Text className="font-medium text-neutral-900">{line.description}</Text> ·{" "}
        {formatZar(line.unitPriceCents)}
      </Text>
      <Text className="mt-xs text-xs text-neutral-500">
        The gown they had put aside goes back on the shelf and the new one is held instead.
      </Text>

      <Text className="mt-lg text-sm font-medium text-neutral-700">Find the replacement</Text>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Product name"
        accessibilityLabel="Search for a replacement item"
        className="mt-xs rounded-md border border-neutral-300 px-md py-sm text-base text-neutral-900"
        style={{ minHeight: tapTarget.pos }}
      />

      {query.trim().length > 0 && matches.length === 0 && (
        <Text className="mt-md text-sm text-neutral-500">Nothing matches that.</Text>
      )}

      <View className="mt-sm gap-sm">
        {matches.map(({ v, product }) => {
          const label = [product?.name, v.size, v.colour, v.fabric].filter(Boolean).join(" · ");
          return (
            <Pressable
              key={v.id}
              onPress={() =>
                onSwap({ variantId: v.id, description: label, unitPriceCents: v.sale_price_cents ?? 0 })
              }
              className="flex-row items-center justify-between rounded-md border border-neutral-200 bg-white px-md py-sm active:bg-neutral-50"
              style={{ minHeight: tapTarget.pos }}
            >
              <Text className="flex-1 pr-sm text-sm text-neutral-900" numberOfLines={2}>
                {label}
              </Text>
              <Text className="text-sm font-semibold text-neutral-900">
                {formatZar(v.sale_price_cents ?? 0)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Modal>
  );
}
