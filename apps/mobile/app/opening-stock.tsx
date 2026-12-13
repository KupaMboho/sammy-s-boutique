import { fieldErrors, formatCents, formatUsd, openingCountSchema } from "@sammys/core";
import { Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import { space } from "@sammys/ui";
import { Badge } from "../components/ui/Badge";
import { Banner } from "../components/ui/Banner";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Screen } from "../components/ui/Screen";
import { Text } from "../components/ui/Text";
import { TextField } from "../components/ui/TextField";
import { useApp } from "../lib/AppProvider";
import { type OpeningRow, listOpeningRows, recordOpeningCount } from "../lib/stock/openingStock";

interface Entry {
  readonly qty: string;
  readonly cost: string;
}

/**
 * Day one: count what is on the shelf. Each product is saved on its own, so
 * she can stop halfway and carry on later. The cost pre-fills from the supplier
 * list at the default rate; it is what profit is worked out from, so she can
 * correct it.
 */
export default function OpeningStockScreen() {
  const { repo, writeContext } = useApp();
  const [rows, setRows] = useState<readonly OpeningRow[] | null>(null);
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await listOpeningRows(repo));
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, [repo]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const entryFor = (row: OpeningRow): Entry =>
    entries[row.productId] ?? {
      qty: "",
      cost: row.suggestedCostCents !== null ? formatCents(row.suggestedCostCents) : "",
    };

  const save = async (row: OpeningRow) => {
    const entry = entryFor(row);
    const parsed = openingCountSchema.safeParse({ qty: entry.qty, unitCostUsd: entry.cost });
    if (!parsed.success) {
      const errs = fieldErrors(parsed.error);
      setErrors({ ...errors, [row.productId]: errs.qty ?? errs.unitCostUsd ?? "Check the count" });
      return;
    }
    try {
      await recordOpeningCount(
        repo,
        writeContext(),
        row.productId,
        parsed.data.qty ?? 0,
        parsed.data.unitCostUsd,
      );
      setErrors({ ...errors, [row.productId]: "" });
      await load();
    } catch (e) {
      setErrors({ ...errors, [row.productId]: e instanceof Error ? e.message : String(e) });
    }
  };

  const done = rows?.filter((r) => r.counted).length ?? 0;

  return (
    <Screen scroll={false}>
      <Stack.Screen options={{ headerShown: true, title: "Opening count" }} />
      {loadError ? (
        <Banner tone="danger" title="Couldn't load products" message={loadError} />
      ) : null}
      {rows ? (
        <Text tone="secondary">
          {done} of {rows.length} counted. Skip anything you don&apos;t have.
        </Text>
      ) : null}
      <FlatList
        data={rows ?? []}
        keyExtractor={(r) => r.productId}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => {
          const entry = entryFor(item);
          return (
            <Card style={styles.card}>
              <Text variant="heading">
                {item.name}
                {item.variant ? ` (${item.variant})` : ""}
              </Text>
              {item.counted ? (
                <Badge tone="success" label={`Counted · ${item.onHand} on hand`} />
              ) : (
                <>
                  <View style={styles.row}>
                    <View style={styles.flex}>
                      <TextField
                        label="How many"
                        value={entry.qty}
                        onChangeText={(qty) =>
                          setEntries({ ...entries, [item.productId]: { ...entry, qty } })
                        }
                        keyboardType="number-pad"
                      />
                    </View>
                    <View style={styles.flex}>
                      <TextField
                        label="Cost each (USD)"
                        value={entry.cost}
                        onChangeText={(cost) =>
                          setEntries({ ...entries, [item.productId]: { ...entry, cost } })
                        }
                        keyboardType="decimal-pad"
                        placeholder="unknown"
                      />
                    </View>
                  </View>
                  {item.suggestedCostCents !== null ? (
                    <Text variant="caption" tone="secondary">
                      {formatUsd(item.suggestedCostCents)} is the supplier list price at the default
                      rate. Check it.
                    </Text>
                  ) : null}
                  {errors[item.productId] ? (
                    <Banner tone="danger" title={errors[item.productId] ?? ""} />
                  ) : null}
                  <Button
                    label="Save count"
                    variant="secondary"
                    disabled={entry.qty.trim() === ""}
                    onPress={() => save(item)}
                  />
                </>
              )}
            </Card>
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.sm, paddingBottom: space.xl },
  card: { gap: space.sm },
  row: { flexDirection: "row", gap: space.sm },
  flex: { flex: 1 },
});
