import { formatUsd } from "@sammys/core";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Screen } from "../../components/ui/Screen";
import { Text } from "../../components/ui/Text";
import { TextField } from "../../components/ui/TextField";
import { useApp } from "../../lib/AppProvider";
import { useSale } from "../../lib/sales/useSale";
import { voidSale } from "../../lib/sales/voidAndRefund";

/** For a sale that should never have happened. Goods back in stock, money back out. */
export default function VoidScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { sale } = useSale(id);
  const { repo, writeContext } = useApp();
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!id) return;
    setSaving(true);
    setError(null);
    try {
      await voidSale(repo, writeContext(), id, reason);
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: `Void ${sale?.receiptNo ?? ""}` }} />
      <Banner
        tone="warning"
        title="Voiding can't be undone"
        message={
          sale
            ? `All ${sale.lines.reduce((s, l) => s + l.qty, 0)} items go back into stock and ${formatUsd(sale.totalCents)} is recorded as handed back. The sale stays in the list, marked voided.`
            : undefined
        }
      />
      <Text tone="secondary">
        Use this for a mistake (wrong items, rung up twice). If the customer returned goods, use
        Refund instead.
      </Text>
      <TextField
        label="Reason"
        value={reason}
        onChangeText={setReason}
        placeholder="e.g. Rang up twice"
        autoFocus
      />
      {error ? <Banner tone="danger" title={error} /> : null}
      <Button
        label={saving ? "Voiding…" : "Void sale"}
        size="large"
        disabled={saving || reason.trim().length < 3}
        onPress={submit}
      />
    </Screen>
  );
}
