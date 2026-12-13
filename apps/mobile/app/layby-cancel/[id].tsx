import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
  formatCents,
  formatUsd,
  mainPaymentMethod,
  parseAmountToCents,
} from "@sammys/core";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";
import { space } from "@sammys/ui";
import { MoneyRow } from "../../components/MoneyRow";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Screen } from "../../components/ui/Screen";
import { Segmented } from "../../components/ui/Segmented";
import { Text } from "../../components/ui/Text";
import { TextField } from "../../components/ui/TextField";
import { useApp } from "../../lib/AppProvider";
import { cancelLayby } from "../../lib/accounts/accounts";
import { useSale } from "../../lib/sales/useSale";

/** Cancel an open lay-by: goods back on the shelf, give back what Sammy decides. */
export default function CancelLaybyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { sale } = useSale(id);
  const { repo, writeContext } = useApp();
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [giveBack, setGiveBack] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const paid = sale ? sale.payments.reduce((s, p) => s + p.amountCents, 0) : 0;
  useEffect(() => {
    if (!sale) return;
    setGiveBack(formatCents(sale.payments.reduce((s, p) => s + p.amountCents, 0)));
    setMethod(mainPaymentMethod(sale.payments.filter((p) => p.amountCents > 0)));
  }, [sale]);

  let refundCents: number | null = null;
  try {
    refundCents = giveBack.trim() === "" ? 0 : parseAmountToCents(giveBack);
  } catch {
    refundCents = null;
  }
  const kept = refundCents === null ? null : paid - refundCents;

  const submit = async () => {
    if (!sale || refundCents === null) return;
    setSaving(true);
    setError(null);
    try {
      await cancelLayby(repo, writeContext(), sale.id, { reason, refundCents, method });
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: "Cancel lay-by" }} />
      {sale ? (
        <>
          <Text tone="secondary">
            {sale.receiptNo} for {sale.customerName ?? "a customer"}. The goods go back on the
            shelf.
          </Text>
          <Card style={styles.card}>
            <MoneyRow label="Lay-by total" value={formatUsd(sale.totalCents)} />
            <MoneyRow label="They have paid" value={formatUsd(paid)} strong />
          </Card>
          <TextField
            label="Why is it cancelled?"
            value={reason}
            onChangeText={setReason}
            placeholder="e.g. Changed her mind"
          />
          <TextField
            label="Give back"
            value={giveBack}
            onChangeText={setGiveBack}
            keyboardType="decimal-pad"
            hint="All of it, some, or 0 if you keep the deposit"
            error={refundCents === null ? "Enter an amount like 5.00" : undefined}
          />
          {refundCents !== null && refundCents > 0 ? (
            <Segmented
              label="Given back as"
              value={method}
              onChange={setMethod}
              options={PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))}
            />
          ) : null}
          {kept !== null && kept > 0 ? (
            <Banner
              tone="info"
              title={`You keep ${formatUsd(kept)}`}
              message="It counts as income today."
            />
          ) : null}
          {error ? <Banner tone="danger" title={error} /> : null}
          <Button
            label={saving ? "Saving…" : "Cancel lay-by"}
            size="large"
            disabled={saving || refundCents === null || reason.trim().length < 3}
            onPress={submit}
          />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.xs },
});
