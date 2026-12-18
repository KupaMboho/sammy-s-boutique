import { HeaderShownContext } from "expo-router/react-navigation";
import { type ReactNode, useContext } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { semantic, space } from "@sammys/ui";
import { Text } from "./Text";

interface Props {
  readonly title?: string;
  readonly children: ReactNode;
  /** Lists bring their own FlatList; everything else scrolls here. */
  readonly scroll?: boolean;
}

export function Screen({ title, children, scroll = true }: Props) {
  // Under a navigation header the header already clears the status bar; adding
  // the top inset again left a big empty band below "Payment", "Sale complete"…
  const headerShown = useContext(HeaderShownContext);
  const { bottom } = useSafeAreaInsets();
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
    <SafeAreaView
      style={styles.safe}
      edges={headerShown ? ["left", "right"] : ["top", "left", "right"]}
    >
      {scroll ? (
        // Bottom padding keeps the last card clear of the gesture bar.
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: space.xl + bottom }]}>
          {content}
        </ScrollView>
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
