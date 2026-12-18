import { StyleSheet, View } from "react-native";
import { space } from "@sammys/ui";
import { Text } from "./ui/Text";

/** "Label ......... $9.00". `strong` for totals. */
export function MoneyRow({
  label,
  value,
  strong,
}: {
  readonly label: string;
  readonly value: string;
  readonly strong?: boolean;
}) {
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text
        variant={strong ? "heading" : "body"}
        tone={strong ? "primary" : "secondary"}
        style={styles.label}
      >
        {label}
      </Text>
      <Text variant={strong ? "title" : "body"} style={styles.value}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: space.md,
  },
  // A long product name wraps; the amount never gets pushed off the card.
  label: { flex: 1, flexShrink: 1 },
  value: { flexShrink: 0, fontVariant: ["tabular-nums"] },
});
