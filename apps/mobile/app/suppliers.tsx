import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import { radius, semantic, space, tapTarget } from "@sammys/ui";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { Screen } from "../components/ui/Screen";
import { Text } from "../components/ui/Text";
import { useApp } from "../lib/AppProvider";
import { type Supplier, listSuppliers } from "../lib/suppliers/suppliers";

export default function SuppliersScreen() {
  const { repo } = useApp();
  const router = useRouter();
  const [rows, setRows] = useState<readonly Supplier[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      listSuppliers(repo).then(setRows);
    }, [repo]),
  );

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: "Suppliers" }} />
      <Button label="Add supplier" onPress={() => router.push("/supplier/new")} />
      {rows && rows.length === 0 ? (
        <EmptyState title="No suppliers yet" message="Add the shop you buy stock from." />
      ) : null}
      {rows?.map((s) => (
        <Pressable
          key={s.id}
          accessibilityRole="button"
          onPress={() => router.push(`/supplier/${s.id}`)}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          <Text variant="heading">{s.name}</Text>
          <Text variant="caption" tone="secondary">
            {[s.country, s.contactName, s.phone].filter(Boolean).join(" · ") || "No details"}
          </Text>
        </Pressable>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: tapTarget.primary,
    justifyContent: "center",
    gap: space.xxs,
    padding: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: semantic.border,
  },
  pressed: { backgroundColor: semantic.primarySoft },
});
