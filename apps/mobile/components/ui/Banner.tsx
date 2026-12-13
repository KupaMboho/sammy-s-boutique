import { Pressable, StyleSheet, View } from "react-native";
import { colour, radius, space, tapTarget } from "@sammys/ui";
import { Text } from "./Text";

interface Props {
  readonly title: string;
  readonly message?: string;
  readonly tone?: "warning" | "info" | "danger";
  readonly onPress?: () => void;
}

export function Banner({ title, message, tone = "warning", onPress }: Props) {
  const palette = colour[tone];
  const body = (
    <View style={[styles.banner, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      <Text variant="label" style={{ color: palette.fg }}>
        {title}
      </Text>
      {message ? (
        <Text variant="caption" style={{ color: palette.fg }}>
          {message}
        </Text>
      ) : null}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable accessibilityRole="button" onPress={onPress}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    minHeight: tapTarget.min,
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    gap: space.xxs,
  },
});
