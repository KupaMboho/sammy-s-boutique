import { ACCOUNT_KIND_LABELS, formatShortDate, formatUsd, isOverdue } from "@sammys/core";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { radius, semantic, space, tapTarget } from "@sammys/ui";
import { Badge } from "../components/ui/Badge";
import { Banner } from "../components/ui/Banner";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { Screen } from "../components/ui/Screen";
import { Segmented } from "../components/ui/Segmented";
import { Text } from "../components/ui/Text";
import { useApp } from "../lib/AppProvider";
import { type Account, listAccounts } from "../lib/accounts/accounts";
import { todayInHarare } from "../lib/settings/fx";

type Show = "all" | "layby" | "credit";

/** Who owes what: every open lay-by and unpaid credit sale, oldest first. */
export default function AccountsScreen() {
  const { repo } = useApp();
  const router = useRouter();
  const [rows, setRows] = useState<readonly Account[] | null>(null);
  const [show, setShow] = useState<Show>("all");
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      listAccounts(repo, { openOnly: true })
        .then((a) => {
          setRows(a);
          setError(null);
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, [repo]),
  );

  const today = todayInHarare();
  const shown = (rows ?? []).filter((a) => show === "all" || a.kind === show);
  const total = shown.reduce((s, a) => s + Math.max(0, a.balanceCents), 0);
  const overdue = shown.filter((a) => isOverdue(a.dueDate, today, a.balanceCents)).length;

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: "Lay-bys & credit" }} />
      <Segmented
        label="Show"
        value={show}
        onChange={setShow}
        options={[
          { value: "all", label: "All" },
          { value: "layby", label: "Lay-bys" },
          { value: "credit", label: "Credit" },
        ]}
      />
      {error ? <Banner tone="danger" title="Couldn't load" message={error} /> : null}
      {rows ? (
        <Card style={styles.total}>
          <Text tone="secondary">Owed to you</Text>
          <Text variant="display">{formatUsd(total)}</Text>
          <Text variant="caption" tone="secondary">
            {shown.length} open{overdue > 0 ? ` · ${overdue} overdue` : ""}
          </Text>
        </Card>
      ) : null}
      {rows && shown.length === 0 ? (
        <EmptyState
          title="Nothing owed"
          message="Open lay-bys and unpaid credit sales show here."
        />
      ) : null}
      {shown.map((a) => {
        const late = isOverdue(a.dueDate, today, a.balanceCents);
        return (
          <Pressable
            key={a.saleId}
            accessibilityRole="button"
            onPress={() => router.push(`/sale/${a.saleId}`)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <View style={styles.flex}>
              <Text variant="heading">{a.customerName ?? "No customer"}</Text>
              <Text variant="caption" tone="secondary">
                {ACCOUNT_KIND_LABELS[a.kind]} {a.receiptNo} · {formatShortDate(a.openedAt)} · paid{" "}
                {formatUsd(a.paidCents)} of {formatUsd(a.totalCents)}
              </Text>
              {late ? (
                <Badge tone="danger" label={`Overdue since ${a.dueDate}`} />
              ) : a.dueDate ? (
                <Text variant="caption" tone="secondary">
                  Due by {a.dueDate}
                </Text>
              ) : null}
              {a.kind === "layby" && a.balanceCents <= 0 ? (
                <Badge tone="success" label="Paid: ready to hand over" />
              ) : null}
            </View>
            <Text variant="heading">{formatUsd(Math.max(0, a.balanceCents))}</Text>
          </Pressable>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  total: { alignItems: "center", gap: space.xs },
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
