import { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { radius, semantic, space, tapTarget } from "@sammys/ui";
import { useApp } from "../lib/AppProvider";
import { type Customer, createCustomer, searchCustomers } from "../lib/customers/customers";
import { Sheet } from "./Sheet";
import { Button } from "./ui/Button";
import { Text } from "./ui/Text";
import { TextField } from "./ui/TextField";

/** Pick a customer or add one: name required, phone for sending receipts. */
export function CustomerSheet({
  visible,
  onPick,
  onClose,
}: {
  readonly visible: boolean;
  readonly onPick: (customer: Customer) => void;
  readonly onClose: () => void;
}) {
  const { repo, writeContext } = useApp();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly Customer[]>([]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [salon, setSalon] = useState("");
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!visible) return;
    let live = true;
    searchCustomers(repo, query).then((found) => {
      if (live) setResults(found);
    });
    return () => {
      live = false;
    };
  }, [repo, query, visible]);

  useEffect(() => {
    if (visible) {
      setAdding(false);
      setQuery("");
      setError(undefined);
    }
  }, [visible]);

  const save = async () => {
    if (!name.trim()) return setError("Name is required");
    try {
      const customer = await createCustomer(repo, writeContext(), {
        name,
        phone,
        businessName: salon,
      });
      setName("");
      setPhone("");
      setSalon("");
      onPick(customer);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Sheet visible={visible} title={adding ? "New customer" : "Customer"} onClose={onClose}>
      {adding ? (
        <>
          <TextField
            label="Name"
            value={name}
            onChangeText={(t) => {
              setName(t);
              setError(undefined);
            }}
            error={error}
            autoFocus
            autoCapitalize="words"
          />
          <TextField
            label="Phone (for WhatsApp receipts)"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            placeholder="0771 234 567"
          />
          <TextField
            label="Salon (optional)"
            value={salon}
            onChangeText={setSalon}
            autoCapitalize="words"
          />
          <View style={styles.row}>
            <Button
              label="Back"
              variant="secondary"
              onPress={() => setAdding(false)}
              style={styles.flex}
            />
            <Button label="Save customer" onPress={save} style={styles.flex} />
          </View>
        </>
      ) : (
        <>
          <TextField
            label="Search"
            value={query}
            onChangeText={setQuery}
            placeholder="Name, phone or salon"
            autoCorrect={false}
          />
          <FlatList
            data={results}
            keyExtractor={(c) => c.id}
            style={styles.list}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <Text tone="secondary" style={styles.empty}>
                {query ? "No one by that name yet." : "No customers yet."}
              </Text>
            }
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="button"
                onPress={() => onPick(item)}
                style={({ pressed }) => [styles.item, pressed && styles.pressed]}
              >
                <Text variant="heading">{item.name}</Text>
                <Text variant="caption" tone="secondary">
                  {[item.businessName, item.phone].filter(Boolean).join(" · ") || "No phone"}
                </Text>
              </Pressable>
            )}
          />
          <Button
            label="Add new customer"
            variant="secondary"
            onPress={() => {
              setName(query);
              setAdding(true);
            }}
          />
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: space.sm },
  flex: { flex: 1 },
  list: { maxHeight: 320 },
  empty: { paddingVertical: space.md },
  item: {
    minHeight: tapTarget.min,
    justifyContent: "center",
    paddingVertical: space.sm,
    paddingHorizontal: space.sm,
    borderRadius: radius.md,
  },
  pressed: { backgroundColor: semantic.primarySoft },
});
