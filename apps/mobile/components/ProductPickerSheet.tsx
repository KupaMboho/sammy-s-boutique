import { useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet } from "react-native";
import { radius, semantic, space, tapTarget } from "@sammys/ui";
import { filterProducts } from "../lib/data/filterProducts";
import type { ProductListItem } from "../lib/data/useProducts";
import { Sheet } from "./Sheet";
import { Text } from "./ui/Text";
import { TextField } from "./ui/TextField";

/** Search and pick one product. Products already chosen are left out. */
export function ProductPickerSheet({
  visible,
  products,
  exclude,
  onPick,
  onClose,
}: {
  readonly visible: boolean;
  readonly products: readonly ProductListItem[];
  readonly exclude: ReadonlySet<string>;
  readonly onPick: (product: ProductListItem) => void;
  readonly onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const shown = useMemo(
    () =>
      filterProducts(
        products.filter((p) => p.isActive && !exclude.has(p.id)),
        query,
        null,
      ),
    [products, exclude, query],
  );
  return (
    <Sheet visible={visible} title="Add a product" onClose={onClose}>
      <TextField
        label="Search"
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        placeholder="Product name"
      />
      <FlatList
        data={shown}
        keyExtractor={(p) => p.id}
        style={styles.list}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<Text tone="secondary">Nothing matches.</Text>}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setQuery("");
              onPick(item);
            }}
            style={({ pressed }) => [styles.item, pressed && styles.pressed]}
          >
            <Text variant="heading">
              {item.name}
              {item.variant ? ` (${item.variant})` : ""}
            </Text>
            <Text variant="caption" tone="secondary">
              {item.onHand} on hand · pack of {item.packSize}
            </Text>
          </Pressable>
        )}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { maxHeight: 360 },
  item: {
    minHeight: tapTarget.min,
    justifyContent: "center",
    paddingVertical: space.sm,
    paddingHorizontal: space.sm,
    borderRadius: radius.md,
  },
  pressed: { backgroundColor: semantic.primarySoft },
});
