import type { ReactNode } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { radius, semantic, space } from "@sammys/ui";

export function Card({
  children,
  style,
}: {
  readonly children: ReactNode;
  readonly style?: ViewStyle;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: semantic.surfaceRaised,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: semantic.border,
    padding: space.md,
  },
});
