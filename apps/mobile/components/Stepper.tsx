import { Pressable, StyleSheet, View } from "react-native";
import { fontSize, fontWeight, radius, semantic, tapTarget } from "@sammys/ui";
import { Text } from "./ui/Text";

interface Props {
  readonly value: number;
  readonly onChange: (value: number) => void;
  readonly label: string;
  readonly min?: number;
  readonly max?: number;
}

/** − qty + with 48px buttons. Going below `min` (default 0) is how a line is removed. */
export function Stepper({ value, onChange, label, min = 0, max = 999 }: Props) {
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={value - 1 < 1 && min === 0 ? `Remove ${label}` : `One less ${label}`}
        disabled={value <= min}
        onPress={() => onChange(value - 1)}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      >
        {({ pressed }) => (
          <Text style={[styles.symbol, pressed && styles.symbolPressed]} tone="brand">
            −
          </Text>
        )}
      </Pressable>
      <Text style={styles.value} accessibilityLabel={`${value} ${label}`} accessibilityRole="text">
        {value}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`One more ${label}`}
        disabled={value >= max}
        onPress={() => onChange(value + 1)}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      >
        {({ pressed }) => (
          <Text style={[styles.symbol, pressed && styles.symbolPressed]} tone="brand">
            +
          </Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  button: {
    width: tapTarget.min,
    height: tapTarget.min,
    borderRadius: radius.card,
    borderWidth: 1.5,
    borderColor: semantic.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { backgroundColor: semantic.primarySoft },
  symbol: { fontSize: fontSize["2xl"], fontWeight: fontWeight.bold, lineHeight: 28 },
  symbolPressed: { color: semantic.onPrimarySoft },
  value: {
    minWidth: 40,
    textAlign: "center",
    fontSize: fontSize.lg,
    fontWeight: fontWeight.semibold,
    fontVariant: ["tabular-nums"],
  },
});
