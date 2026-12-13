import { StyleSheet, View } from "react-native";
import { space } from "@sammys/ui";
import { Text } from "./Text";

export function EmptyState({
  title,
  message,
}: {
  readonly title: string;
  readonly message: string;
}) {
  return (
    <View style={styles.wrap}>
      <Text variant="heading">{title}</Text>
      <Text tone="secondary" style={styles.message}>
        {message}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    paddingVertical: space["2xl"],
    paddingHorizontal: space.lg,
    gap: space.sm,
  },
  message: { textAlign: "center" },
});
