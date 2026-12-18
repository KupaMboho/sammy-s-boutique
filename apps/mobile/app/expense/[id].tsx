import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  type ExpenseFormInput,
  expenseFormSchema,
  fieldErrors,
  formatCents,
} from "@sammys/core";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { radius, semantic, space, tapTarget } from "@sammys/ui";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Screen } from "../../components/ui/Screen";
import { Text } from "../../components/ui/Text";
import { TextField } from "../../components/ui/TextField";
import { useApp } from "../../lib/AppProvider";
import { deleteExpense, loadExpense, saveExpense } from "../../lib/expenses/expenses";
import { todayInHarare } from "../../lib/settings/fx";

/** Add (`/expense/new`) or edit an expense. */
export default function ExpenseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === "new";
  const { repo, writeContext } = useApp();
  const router = useRouter();
  const [form, setForm] = useState<ExpenseFormInput>({
    spentOn: todayInHarare(),
    category: "transport",
    amountUsd: "",
    method: "",
    note: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (isNew || !id) return;
    loadExpense(repo, id).then((e) => {
      if (e)
        setForm({
          spentOn: e.spentOn,
          category: e.category,
          amountUsd: formatCents(e.amountUsdCents),
          method: e.method ?? "",
          note: e.note ?? "",
        });
    });
  }, [repo, id, isNew]);

  const set = <K extends keyof ExpenseFormInput>(key: K, value: ExpenseFormInput[K]) =>
    setForm({ ...form, [key]: value });

  const save = async () => {
    const parsed = expenseFormSchema.safeParse(form);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    try {
      await saveExpense(repo, writeContext(), isNew ? null : (id ?? null), parsed.data);
      router.back();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: isNew ? "New expense" : "Expense" }} />
      <Text variant="label">What for</Text>
      <View style={styles.chips}>
        {EXPENSE_CATEGORIES.map((c) => {
          const on = form.category === c;
          return (
            <Pressable
              key={c}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => set("category", c)}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text variant="label" tone={on ? "inverse" : "primary"}>
                {EXPENSE_CATEGORY_LABELS[c]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <TextField
        label="Amount (USD)"
        value={form.amountUsd}
        onChangeText={(t) => set("amountUsd", t)}
        error={errors.amountUsd}
        keyboardType="decimal-pad"
      />
      <TextField
        label="Date"
        value={form.spentOn}
        onChangeText={(t) => set("spentOn", t)}
        error={errors.spentOn}
      />
      <TextField
        label="Paid with (optional)"
        value={form.method}
        onChangeText={(t) => set("method", t)}
        placeholder="Cash, EcoCash…"
      />
      <TextField label="Note (optional)" value={form.note} onChangeText={(t) => set("note", t)} />
      {saveError ? <Banner tone="danger" title={saveError} /> : null}
      <Button label="Save" size="large" onPress={save} />
      {!isNew && id ? (
        <Button
          label="Delete expense"
          variant="ghost"
          onPress={async () => {
            try {
              await deleteExpense(repo, writeContext(), id);
              router.back();
            } catch (e) {
              setSaveError(e instanceof Error ? e.message : String(e));
            }
          }}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: {
    minHeight: tapTarget.min,
    paddingHorizontal: space.md,
    justifyContent: "center",
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: semantic.border,
    backgroundColor: semantic.surface,
  },
  chipOn: { backgroundColor: semantic.secondary, borderColor: semantic.secondary },
});
