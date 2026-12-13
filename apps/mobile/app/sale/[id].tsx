import {
  ACCOUNT_KIND_LABELS,
  SALE_STATUS_LABELS,
  canCompleteLayby,
  canRefund,
  canVoid,
  formatReceiptDate,
  formatUsd,
} from "@sammys/core";
import { useState } from "react";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { semantic, space } from "@sammys/ui";
import { ReceiptView } from "../../components/ReceiptView";
import { Badge } from "../../components/ui/Badge";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Screen } from "../../components/ui/Screen";
import { Text } from "../../components/ui/Text";
import { useApp } from "../../lib/AppProvider";
import { completeLayby } from "../../lib/accounts/accounts";
import { saleBalance, toReceiptData } from "../../lib/sales/loadSale";
import { useSale } from "../../lib/sales/useSale";

export default function SaleDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { sale, business, error, reload } = useSale(id);
  const { repo, writeContext } = useApp();
  const router = useRouter();
  const [actionError, setActionError] = useState<string | null>(null);
  const balance = sale ? saleBalance(sale) : 0;
  const isAccount = sale ? sale.kind !== "sale" : false;
  const laybyOpen = sale?.kind === "layby" && sale.status === "open";
  const canPay =
    sale !== null &&
    sale !== undefined &&
    isAccount &&
    balance > 0 &&
    (laybyOpen || (sale.kind === "credit" && sale.status !== "voided"));

  const handOver = async () => {
    if (!sale) return;
    setActionError(null);
    try {
      await completeLayby(repo, writeContext(), sale.id);
      await reload();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: sale?.receiptNo ?? "Sale" }} />
      {error ? <Banner tone="danger" title="Couldn't load the sale" message={error} /> : null}
      {sale === undefined ? <ActivityIndicator color={semantic.primary} /> : null}
      {sale === null ? <Text>Sale not found.</Text> : null}
      {sale && business ? (
        <>
          {isAccount ? (
            <Badge tone="info" label={ACCOUNT_KIND_LABELS[sale.kind as "layby" | "credit"]} />
          ) : null}
          {sale.status !== "completed" ? (
            <Badge
              tone={sale.status === "voided" ? "danger" : "warning"}
              label={SALE_STATUS_LABELS[sale.status]}
            />
          ) : null}
          {sale.voidReason ? (
            <Text tone="secondary">
              {sale.status === "cancelled" ? "Cancelled" : "Voided"}: {sale.voidReason}
            </Text>
          ) : null}
          {isAccount && sale.status !== "voided" && sale.status !== "cancelled" ? (
            <Card style={styles.refunds}>
              <Text variant="heading">
                {balance > 0 ? `Still to pay: ${formatUsd(balance)}` : "Paid in full"}
              </Text>
              {sale.dueDate && balance > 0 ? (
                <Text tone="secondary">Due by {sale.dueDate}</Text>
              ) : null}
              {laybyOpen ? (
                <Text tone="secondary">
                  The goods are set aside. Hand them over once it's paid in full.
                </Text>
              ) : null}
            </Card>
          ) : null}
          {actionError ? <Banner tone="danger" title={actionError} /> : null}
          {sale.locationNote ? <Text tone="secondary">Where: {sale.locationNote}</Text> : null}

          <ReceiptView data={toReceiptData(sale, business)} phone={sale.customerPhone} />

          {sale.refunds.length > 0 ? (
            <Card style={styles.refunds}>
              <Text variant="heading">Refunds</Text>
              {sale.refunds.map((r) => (
                <View key={r.id}>
                  <Text>
                    {formatUsd(r.amountCents)} · {formatReceiptDate(r.refundedAt)}
                  </Text>
                  <Text variant="caption" tone="secondary">
                    {r.reason}
                    {r.restock ? " · back in stock" : " · not restocked"}
                  </Text>
                </View>
              ))}
            </Card>
          ) : null}

          <View style={styles.actions}>
            {canPay ? (
              <Button
                label="Take a payment"
                onPress={() => router.push({ pathname: "/pay", params: { saleId: sale.id } })}
              />
            ) : null}
            {laybyOpen && canCompleteLayby(balance) ? (
              <Button label="Hand over the goods" onPress={handOver} />
            ) : null}
            {laybyOpen ? (
              <Button
                label="Cancel lay-by"
                variant="ghost"
                onPress={() => router.push(`/layby-cancel/${sale.id}`)}
              />
            ) : null}
            {canRefund(sale.status) ? (
              <Button
                label="Refund items"
                variant="secondary"
                onPress={() => router.push(`/refund/${sale.id}`)}
              />
            ) : null}
            {canVoid(sale.status) ? (
              <Button
                label="Void sale"
                variant="ghost"
                onPress={() => router.push(`/void/${sale.id}`)}
              />
            ) : null}
          </View>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  refunds: { gap: space.sm },
  actions: { gap: space.sm },
});
