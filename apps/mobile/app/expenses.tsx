import { EXPENSE_CATEGORY_LABELS, formatUsd } from "@sammys/core";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { radius, semantic, space, tapTarget } from "@sammys/ui";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { Screen } from "../components/ui/Screen";
import { Text } from "../components/ui/Text";
import { useApp } from "../lib/AppProvider";
import { type Expense, listExpenses } from "../lib/expenses/expenses";

/** Running costs (transport, data, packaging) that come off profit in the dashboard. */
export default function ExpensesScreen() {
  const { repo } = useApp();
  const router = useRouter();
  const [rows, setRows] = useState<readonly Expense[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      listExpenses(repo).then(setRows);
    }, [repo]),
  );

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: "Expenses" }} />
      <Button label="Add expense" onPress={() => router.push("/expense/new")} />
      {rows && rows.length === 0 ? (
        <EmptyState title="No expenses yet" message="Transport, airtime, packaging and so on." />
      ) : null}
      {rows?.map((e) => (
        <Pressable
          key={e.id}
          accessibilityRole="button"
          onPress={() => router.push(`/expense/${e.id}`)}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          <View style={styles.flex}>
            <Text variant="heading">{EXPENSE_CATEGORY_LABELS[e.category]}</Text>
            <Text variant="caption" tone="secondary">
              {e.spentOn}
              {e.note ? ` · ${e.note}` : ""}
            </Text>
          </View>
          <Text variant="heading">{formatUsd(e.amountUsdCents)}</Text>
        </Pressable>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: tapTarget.primary,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: semantic.border,
  },
  pressed: { backgroundColor: semantic.primarySoft },
  flex: { flex: 1, gap: space.xxs },
});
