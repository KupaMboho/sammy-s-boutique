import { formatRate, formatUsd, formatZar } from "@sammys/core";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet } from "react-native";
import { space } from "@sammys/ui";
import { MoneyRow } from "../../components/MoneyRow";
import { Badge } from "../../components/ui/Badge";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Screen } from "../../components/ui/Screen";
import { Text } from "../../components/ui/Text";
import { TextField } from "../../components/ui/TextField";
import { useApp } from "../../lib/AppProvider";
import { type PurchaseDetail, loadPurchase, voidPurchase } from "../../lib/purchases/purchases";

export default function PurchaseDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { repo, writeContext } = useApp();
  const [purchase, setPurchase] = useState<PurchaseDetail | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (id) setPurchase(await loadPurchase(repo, id));
  }, [repo, id]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (!purchase) return <Screen>{null}</Screen>;

  const confirmVoid = async () => {
    setError(null);
    try {
      await voidPurchase(repo, writeContext(), purchase.id, reason);
      setVoiding(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: purchase.supplierName ?? "Purchase" }} />
      {purchase.status === "voided" ? (
        <>
          <Badge tone="danger" label="Voided" />
          {purchase.voidReason ? <Text tone="secondary">{purchase.voidReason}</Text> : null}
        </>
      ) : null}
      <Text tone="secondary">
        {purchase.purchasedOn} · rate R{formatRate(purchase.zarPerUsdE4)} per $1
      </Text>
      {purchase.lines.map((line) => (
        <Card key={line.id} style={styles.card}>
          <Text variant="heading">{line.productName}</Text>
          <Text tone="secondary">
            {line.packs > 0 ? `${line.packs} × ${line.packSize}` : ""}
            {line.packs > 0 && line.looseUnits > 0 ? " + " : ""}
            {line.looseUnits > 0 ? `${line.looseUnits} loose` : ""} = {line.units} units at{" "}
            {formatZar(line.unitCostZarCents)}
          </Text>
          {line.allocatedExtraZarCents > 0 ? (
            <Text variant="caption" tone="secondary">
              + {formatZar(line.allocatedExtraZarCents)} share of extra costs
            </Text>
          ) : null}
          <MoneyRow label="Landed cost each" value={formatUsd(line.landedUnitCostUsdCents)} />
        </Card>
      ))}
      <Card style={styles.card}>
        <MoneyRow label="Goods" value={formatZar(purchase.goodsTotalZarCents)} />
        <MoneyRow label="Extra costs" value={formatZar(purchase.extraCostsZarCents)} />
        <MoneyRow label="Total" value={formatZar(purchase.landedTotalZarCents)} strong />
      </Card>
      {purchase.note ? <Text tone="secondary">Note: {purchase.note}</Text> : null}

      {purchase.status === "received" && !voiding ? (
        <Button label="Void this purchase" variant="ghost" onPress={() => setVoiding(true)} />
      ) : null}
      {voiding ? (
        <Card style={styles.card}>
          <Banner
            tone="warning"
            title="Voiding takes these units back out of stock"
            message="Use it when the purchase was entered wrongly, then enter it again correctly."
          />
          <TextField label="Reason" value={reason} onChangeText={setReason} autoFocus />
          {error ? <Banner tone="danger" title={error} /> : null}
          <Button label="Void purchase" disabled={reason.trim().length < 3} onPress={confirmVoid} />
          <Button label="Cancel" variant="ghost" onPress={() => setVoiding(false)} />
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({ card: { gap: space.xs } });
