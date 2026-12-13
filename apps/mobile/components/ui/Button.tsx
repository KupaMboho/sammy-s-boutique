import { Pressable, StyleSheet, type ViewStyle } from "react-native";
import { fontSize, fontWeight, radius, semantic, space, tapTarget } from "@sammys/ui";
import { Text } from "./Text";

interface Props {
  readonly label: string;
  readonly onPress: () => void;
  readonly variant?: "primary" | "secondary" | "ghost";
  readonly size?: "normal" | "large";
  readonly disabled?: boolean;
  readonly accessibilityHint?: string;
  readonly style?: ViewStyle;
}

export function Button({
  label,
  onPress,
  variant = "primary",
  size = "normal",
  disabled,
  accessibilityHint,
  style,
}: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        size === "large" && styles.large,
        variant === "primary" && {
          backgroundColor: pressed ? semantic.primaryPressed : semantic.primary,
        },
        variant === "secondary" && styles.secondary,
        variant === "ghost" && styles.ghost,
        pressed && variant !== "primary" && { backgroundColor: semantic.primarySoft },
        disabled && styles.disabled,
        style,
      ]}
    >
      {({ pressed }) => (
        <Text
          style={[
            styles.label,
            size === "large" && { fontSize: fontSize.lg },
            // Fuchsia on blush is 3.6:1; the darker shade keeps a pressed label at AA.
            pressed && variant !== "primary" && { color: semantic.onPrimarySoft },
          ]}
          tone={variant === "primary" ? "inverse" : "brand"}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: tapTarget.min,
    paddingHorizontal: space.lg,
    borderRadius: radius.card,
    alignItems: "center",
    justifyContent: "center",
  },
  large: { minHeight: tapTarget.primary },
  secondary: {
    borderWidth: 1.5,
    borderColor: semantic.primary,
    backgroundColor: semantic.background,
  },
  ghost: { backgroundColor: "transparent" },
  disabled: { opacity: 0.45 },
  label: { fontWeight: fontWeight.semibold, fontSize: fontSize.base },
});
