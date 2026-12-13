import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { semantic, space } from "@sammys/ui";
import { Text } from "./Text";

interface Props {
  readonly title?: string;
  readonly children: ReactNode;
  /** Lists bring their own FlatList; everything else scrolls here. */
  readonly scroll?: boolean;
}

export function Screen({ title, children, scroll = true }: Props) {
  const content = (
    <>
      {title ? (
        <Text variant="title" accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
      ) : null}
      {children}
    </>
  );
  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      {scroll ? (
        <ScrollView contentContainerStyle={styles.content}>{content}</ScrollView>
      ) : (
        <View style={[styles.content, styles.fill]}>{content}</View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: semantic.background },
  content: { padding: space.md, gap: space.md },
  fill: { flex: 1 },
  title: { marginBottom: space.xs },
});
