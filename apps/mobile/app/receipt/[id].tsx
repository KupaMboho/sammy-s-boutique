import { formatUsd } from "@sammys/core";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, StyleSheet } from "react-native";
import { colour, semantic, space } from "@sammys/ui";
import { ReceiptView } from "../../components/ReceiptView";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Screen } from "../../components/ui/Screen";
import { Text } from "../../components/ui/Text";
import { toReceiptData } from "../../lib/sales/loadSale";
import { useSale } from "../../lib/sales/useSale";

/** Straight after "Complete sale": change to give, then send the receipt. */
export default function ReceiptScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { sale, business, error } = useSale(id);
  const router = useRouter();

  const cash = sale?.payments.find((p) => p.method === "cash" && p.kind === "payment");

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: "Sale complete" }} />
      {error ? <Banner tone="danger" title="Couldn't load the sale" message={error} /> : null}
      {sale === undefined ? <ActivityIndicator color={semantic.primary} /> : null}
      {sale === null ? <Text>Sale not found.</Text> : null}
      {sale && business ? (
        <>
          <Card style={styles.done}>
            <Text variant="heading" style={styles.doneText}>
              Saved · {sale.receiptNo}
            </Text>
            {cash?.changeCents ? (
              <Text variant="display" style={styles.doneText}>
                Change {formatUsd(cash.changeCents)}
              </Text>
            ) : (
              <Text variant="display" style={styles.doneText}>
                {formatUsd(sale.totalCents)}
              </Text>
            )}
          </Card>
          <ReceiptView data={toReceiptData(sale, business)} phone={sale.customerPhone} />
        </>
      ) : null}
      <Button
        label="New sale"
        variant="ghost"
        onPress={() => (router.canGoBack() ? router.back() : router.replace("/sell"))}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  done: {
    alignItems: "center",
    gap: space.xs,
    backgroundColor: colour.success.bg,
    borderColor: colour.success.border,
  },
  doneText: { color: colour.success.fg },
});
