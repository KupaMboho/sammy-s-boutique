import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
  fieldErrors,
  formatCents,
  formatUsd,
  paymentFormSchema,
} from "@sammys/core";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";
import { space } from "@sammys/ui";
import { Banner } from "../components/ui/Banner";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Screen } from "../components/ui/Screen";
import { Segmented } from "../components/ui/Segmented";
import { Text } from "../components/ui/Text";
import { TextField } from "../components/ui/TextField";
import { useApp } from "../lib/AppProvider";
import { listAccounts, recordCustomerPayment, recordPayment } from "../lib/accounts/accounts";
import { loadCustomer } from "../lib/customers/customers";
import { loadSale, saleBalance } from "../lib/sales/loadSale";

/**
 * Takes a payment towards a lay-by or credit sale (`?saleId=`), or towards
 * everything a customer owes, oldest first (`?customerId=`). Never more than
 * what's owed.
 */
export default function PayScreen() {
  const { saleId, customerId } = useLocalSearchParams<{ saleId?: string; customerId?: string }>();
  const { repo, writeContext } = useApp();
  const router = useRouter();
  const [title, setTitle] = useState("Take a payment");
  const [owed, setOwed] = useState<number | null>(null);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      if (saleId) {
        const sale = await loadSale(repo, saleId);
        if (!sale) return;
        const balance = Math.max(0, saleBalance(sale));
        setTitle(`${sale.kind === "layby" ? "Lay-by" : "Credit"} ${sale.receiptNo}`);
        setOwed(balance);
        setAmount(formatCents(balance));
      } else if (customerId) {
        const [customer, open] = await Promise.all([
          loadCustomer(repo, customerId),
          listAccounts(repo, { customerId, openOnly: true }),
        ]);
        const balance = open.reduce((s, a) => s + Math.max(0, a.balanceCents), 0);
        setTitle(customer?.name ?? "Customer");
        setOwed(balance);
        setAmount(formatCents(balance));
      }
    })();
  }, [repo, saleId, customerId]);

  const save = async () => {
    const parsed = paymentFormSchema.safeParse({ amount, reference });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    setSaving(true);
    setSaveError(null);
    try {
      if (saleId) {
        await recordPayment(repo, writeContext(), saleId, [
          { method, amountCents: parsed.data.amount, reference: parsed.data.reference },
        ]);
      } else if (customerId) {
        await recordCustomerPayment(repo, writeContext(), customerId, {
          method,
          amountCents: parsed.data.amount,
          reference: parsed.data.reference,
        });
      }
      router.back();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: "Take a payment" }} />
      <Card style={styles.card}>
        <Text tone="secondary">{title}: still to pay</Text>
        <Text variant="display">{owed === null ? "…" : formatUsd(owed)}</Text>
        {customerId ? (
          <Text variant="caption" tone="secondary">
            Paid towards the oldest first.
          </Text>
        ) : null}
      </Card>
      {owed === 0 ? <Banner tone="info" title="Nothing is owed." /> : null}
      <Segmented
        label="Paid with"
        value={method}
        onChange={setMethod}
        options={PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))}
      />
      <TextField
        label="Amount paid"
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        error={errors.amount}
        hint="Only what you keep: no change is worked out here"
      />
      {method !== "cash" ? (
        <TextField
          label="Reference (optional)"
          value={reference}
          onChangeText={setReference}
          autoCapitalize="characters"
        />
      ) : null}
      {saveError ? <Banner tone="danger" title={saveError} /> : null}
      <Button
        label={saving ? "Saving…" : "Save payment"}
        size="large"
        disabled={saving || !owed}
        onPress={save}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: "center", gap: space.xs },
});
