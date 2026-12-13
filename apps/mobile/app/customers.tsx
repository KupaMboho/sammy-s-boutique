import { formatUsd } from "@sammys/core";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { radius, semantic, space, tapTarget } from "@sammys/ui";
import { SearchField } from "../components/SearchField";
import { Badge } from "../components/ui/Badge";
import { Banner } from "../components/ui/Banner";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { Screen } from "../components/ui/Screen";
import { Text } from "../components/ui/Text";
import { useApp } from "../lib/AppProvider";
import { listAccounts } from "../lib/accounts/accounts";
import { type CustomerListItem, listCustomers } from "../lib/customers/customers";

/** Everyone who has bought, A–Z, with what they owe. */
export default function CustomersScreen() {
  const { repo } = useApp();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<readonly CustomerListItem[] | null>(null);
  const [owed, setOwed] = useState<ReadonlyMap<string, number>>(new Map());
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [customers, open] = await Promise.all([
        listCustomers(repo, query),
        listAccounts(repo, { openOnly: true }),
      ]);
      const map = new Map<string, number>();
      for (const a of open) {
        if (a.customerId && a.balanceCents > 0) {
          map.set(a.customerId, (map.get(a.customerId) ?? 0) + a.balanceCents);
        }
      }
      setRows(customers);
      setOwed(map);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [repo, query]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: "Customers" }} />
      <View style={styles.actions}>
        <Button
          label="Add customer"
          onPress={() => router.push("/customer/new")}
          style={styles.flex}
        />
        <Button
          label="Who owes what"
          variant="secondary"
          onPress={() => router.push("/accounts")}
          style={styles.flex}
        />
      </View>
      <SearchField value={query} onChange={setQuery} placeholder="Search name, phone or salon" />
      {error ? <Banner tone="danger" title="Couldn't load customers" message={error} /> : null}
      {rows && rows.length === 0 ? (
        <EmptyState
          title={query ? "No one matches" : "No customers yet"}
          message="Add a customer here, or when making a sale."
        />
      ) : null}
      {rows?.map((c) => {
        const balance = owed.get(c.id) ?? 0;
        return (
          <Pressable
            key={c.id}
            accessibilityRole="button"
            onPress={() => router.push(`/customer/${c.id}`)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <View style={styles.flex}>
              <Text variant="heading">{c.name}</Text>
              <Text variant="caption" tone="secondary">
                {[c.businessName, c.phone, `${c.salesCount} sale${c.salesCount === 1 ? "" : "s"}`]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </View>
            {balance > 0 ? <Badge tone="warning" label={`Owes ${formatUsd(balance)}`} /> : null}
          </Pressable>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", gap: space.sm },
  flex: { flex: 1, gap: space.xxs },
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
});
