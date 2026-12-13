import { SALE_STATUS_LABELS, canRefund, canVoid, formatReceiptDate, formatUsd } from "@sammys/core";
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
import { toReceiptData } from "../../lib/sales/loadSale";
import { useSale } from "../../lib/sales/useSale";

export default function SaleDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { sale, business, error } = useSale(id);
  const router = useRouter();

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: sale?.receiptNo ?? "Sale" }} />
      {error ? <Banner tone="danger" title="Couldn't load the sale" message={error} /> : null}
      {sale === undefined ? <ActivityIndicator color={semantic.primary} /> : null}
      {sale === null ? <Text>Sale not found.</Text> : null}
      {sale && business ? (
        <>
          {sale.status !== "completed" ? (
            <Badge
              tone={sale.status === "voided" ? "danger" : "warning"}
              label={SALE_STATUS_LABELS[sale.status]}
            />
          ) : null}
          {sale.voidReason ? <Text tone="secondary">Voided: {sale.voidReason}</Text> : null}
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
