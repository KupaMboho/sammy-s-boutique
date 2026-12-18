import { Pressable, ScrollView, StyleSheet } from "react-native";
import { CATEGORY_KEYS, CATEGORY_LABELS, type CategoryKey } from "@sammys/core";
import { radius, semantic, space, tapTarget } from "@sammys/ui";
import { Text } from "./ui/Text";

interface Props {
  readonly selected: CategoryKey | null;
  readonly onSelect: (key: CategoryKey | null) => void;
}

export function CategoryChips({ selected, onSelect }: Props) {
  const chips: ReadonlyArray<readonly [CategoryKey | null, string]> = [
    [null, "All"],
    ...CATEGORY_KEYS.map((key) => [key, CATEGORY_LABELS[key]] as const),
  ];
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroller}
      contentContainerStyle={styles.row}
    >
      {chips.map(([key, label]) => {
        const active = key === selected;
        return (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(key)}
            style={[styles.chip, active && styles.chipActive]}
          >
            <Text variant="label" tone={active ? "inverse" : "primary"}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Without this the list below squeezes the row and cuts the chips in half.
  scroller: { flexGrow: 0, flexShrink: 0 },
  row: { gap: space.sm, paddingVertical: space.xxs, alignItems: "center" },
  chip: {
    minHeight: tapTarget.min,
    paddingHorizontal: space.md,
    justifyContent: "center",
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: semantic.border,
    backgroundColor: semantic.surface,
  },
  chipActive: { backgroundColor: semantic.secondary, borderColor: semantic.secondary },
});
