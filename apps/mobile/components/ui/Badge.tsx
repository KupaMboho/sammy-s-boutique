import { StyleSheet, View } from "react-native";
import { colour, radius, space } from "@sammys/ui";
import { Text } from "./Text";

type Tone = "success" | "warning" | "danger" | "info" | "offline";

/** Always text, never colour alone. */
export function Badge({ label, tone }: { readonly label: string; readonly tone: Tone }) {
  const palette = colour[tone];
  return (
    <View style={[styles.badge, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      <Text variant="caption" style={{ color: palette.fg }}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: space.sm,
    paddingVertical: space.xxs,
  },
});
