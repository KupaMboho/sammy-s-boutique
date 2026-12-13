import { Pressable, StyleSheet, View } from "react-native";
import { fontSize, radius, semantic, space, tapTarget } from "@sammys/ui";
import { Text } from "./ui/Text";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"] as const;

interface Props {
  readonly length: number;
  readonly maxLength: number;
  readonly onDigit: (digit: string) => void;
  readonly onDelete: () => void;
  readonly disabled?: boolean;
}

/** Big 64px keys for one-handed use; dots show progress without revealing digits. */
export function PinPad({ length, maxLength, onDigit, onDelete, disabled }: Props) {
  return (
    <View style={styles.wrap}>
      <View style={styles.dots} accessibilityLabel={`${length} of ${maxLength} digits entered`}>
        {Array.from({ length: maxLength }, (_, i) => (
          <View key={i} style={[styles.dot, i < length && styles.dotFilled]} />
        ))}
      </View>
      <View style={styles.grid}>
        {KEYS.map((key, index) =>
          key === "" ? (
            <View key={index} style={styles.key} />
          ) : (
            <Pressable
              key={index}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={key === "⌫" ? "Delete" : key}
              onPress={() => (key === "⌫" ? onDelete() : onDigit(key))}
              style={({ pressed }) => [
                styles.key,
                styles.keyFace,
                pressed && styles.keyPressed,
                disabled && styles.disabled,
              ]}
            >
              <Text style={styles.keyLabel}>{key}</Text>
            </Pressable>
          ),
        )}
      </View>
    </View>
  );
}

const KEY = tapTarget.primary + space.sm;

const styles = StyleSheet.create({
  wrap: { alignItems: "center", gap: space.lg },
  dots: { flexDirection: "row", gap: space.md, minHeight: space.md },
  dot: {
    width: 14,
    height: 14,
    borderRadius: radius.full,
    borderWidth: 1.5,
    borderColor: semantic.primary,
  },
  dotFilled: { backgroundColor: semantic.primary },
  grid: { flexDirection: "row", flexWrap: "wrap", width: KEY * 3 + space.md * 2, gap: space.md },
  key: { width: KEY, height: KEY, alignItems: "center", justifyContent: "center" },
  keyFace: {
    borderRadius: radius.full,
    backgroundColor: semantic.surface,
    borderWidth: 1,
    borderColor: semantic.border,
  },
  keyPressed: { backgroundColor: semantic.primarySoft },
  keyLabel: { fontSize: fontSize["2xl"] },
  disabled: { opacity: 0.4 },
});
