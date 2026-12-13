import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
  formatUsd,
  mainPaymentMethod,
  planRefund,
  refundPayout,
} from "@sammys/core";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, Switch, View } from "react-native";
import { semantic, space } from "@sammys/ui";
import { MoneyRow } from "../../components/MoneyRow";
import { Stepper } from "../../components/Stepper";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Screen } from "../../components/ui/Screen";
import { Segmented } from "../../components/ui/Segmented";
import { Text } from "../../components/ui/Text";
import { TextField } from "../../components/ui/TextField";
import { useApp } from "../../lib/AppProvider";
import { saleBalance } from "../../lib/sales/loadSale";
import { useSale } from "../../lib/sales/useSale";
import { refundSale } from "../../lib/sales/voidAndRefund";

/** Goods came back: choose how many of each, why, and how the money goes back. */
export default function RefundScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { sale } = useSale(id);
  const { repo, writeContext } = useApp();
  const router = useRouter();
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [restock, setRestock] = useState(true);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (sale) setMethod(mainPaymentMethod(sale.payments.filter((p) => p.kind !== "refund")));
  }, [sale]);

  if (!sale) {
    return (
      <Screen>
        <Stack.Screen options={{ headerShown: true, title: "Refund" }} />
      </Screen>
    );
  }

  const requests = Object.entries(qty)
    .filter(([, n]) => n > 0)
    .map(([saleLineId, n]) => ({ saleLineId, qty: n }));
  let amount = 0;
  if (requests.length > 0) {
    amount = planRefund(
      sale.lines.map((l) => ({
        saleLineId: l.id,
        soldQty: l.qty,
        refundedQty: l.refundedQty,
        lineTotalCents: l.lineTotalCents,
      })),
      requests,
    ).amountCents;
  }

  const owed = Math.max(0, saleBalance(sale));
  const payout = refundPayout(owed, amount);
  const offBalance = amount - payout;

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      await refundSale(repo, writeContext(), {
        saleId: sale.id,
        lines: requests,
        reason,
        restock,
        method,
      });
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  const usedMethods = PAYMENT_METHODS.filter(
    (m) => m === method || sale.payments.some((p) => p.method === m),
  );

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: `Refund ${sale.receiptNo}` }} />
      <Text variant="label" tone="secondary">
        WHAT CAME BACK
      </Text>
      {sale.lines.map((line) => {
        const left = line.qty - line.refundedQty;
        return (
          <Card key={line.id} style={styles.line}>
            <View style={styles.flex}>
              <Text variant="heading">{line.name}</Text>
              <Text variant="caption" tone="secondary">
                Sold {line.qty} for {formatUsd(line.lineTotalCents)}
                {line.refundedQty > 0 ? ` · ${line.refundedQty} already refunded` : ""}
              </Text>
            </View>
            {left > 0 ? (
              <Stepper
                label={line.name}
                value={qty[line.id] ?? 0}
                max={left}
                onChange={(n) => setQty({ ...qty, [line.id]: n })}
              />
            ) : (
              <Text tone="secondary">Refunded</Text>
            )}
          </Card>
        );
      })}

      <TextField
        label="Reason"
        value={reason}
        onChangeText={setReason}
        placeholder="e.g. Wrong shade"
      />
      <View style={styles.switchRow}>
        <View style={styles.flex}>
          <Text>Put back in stock</Text>
          <Text variant="caption" tone="secondary">
            Turn off if it can't be sold again (opened, damaged)
          </Text>
        </View>
        <Switch
          accessibilityLabel="Put back in stock"
          value={restock}
          onValueChange={setRestock}
          trackColor={{ true: semantic.primary, false: semantic.borderStrong }}
        />
      </View>
      {payout > 0 || owed === 0 ? (
        <>
          <Text variant="label" tone="secondary">
            MONEY GOES BACK AS
          </Text>
          <Segmented
            label="Refund method"
            value={method}
            onChange={setMethod}
            options={usedMethods.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))}
          />
        </>
      ) : null}

      <Card style={styles.summary}>
        <MoneyRow label="Refund" value={formatUsd(amount)} strong />
        {owed > 0 ? (
          <>
            <MoneyRow label="Taken off what they owe" value={formatUsd(offBalance)} />
            <MoneyRow label="Money back" value={formatUsd(payout)} />
          </>
        ) : null}
      </Card>
      {error ? <Banner tone="danger" title={error} /> : null}
      <Button
        label={saving ? "Saving…" : `Refund ${formatUsd(amount)}`}
        size="large"
        disabled={saving || requests.length === 0 || reason.trim().length < 3}
        onPress={submit}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  summary: { gap: space.xs },
  line: { flexDirection: "row", alignItems: "center", gap: space.md },
  flex: { flex: 1 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: space.md },
});
