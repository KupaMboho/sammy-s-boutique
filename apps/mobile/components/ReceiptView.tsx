import {
  PAYMENT_METHOD_LABELS,
  type ReceiptData,
  formatReceiptDate,
  formatUsd,
} from "@sammys/core";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { space } from "@sammys/ui";
import { shareReceiptPdf, sendReceiptText } from "../lib/receipts/share";
import { MoneyRow } from "./MoneyRow";
import { Banner } from "./ui/Banner";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { Text } from "./ui/Text";

/** The receipt on screen, with the two ways to send it. */
export function ReceiptView({
  data,
  phone,
}: {
  readonly data: ReceiptData;
  readonly phone: string | null;
}) {
  const [busy, setBusy] = useState<"pdf" | "text" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (kind: "pdf" | "text") => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "pdf") await shareReceiptPdf(data);
      else await sendReceiptText(data, phone);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.wrap}>
      <Card style={styles.card}>
        <Text variant="heading">Receipt {data.receiptNo}</Text>
        <Text variant="caption" tone="secondary">
          {formatReceiptDate(data.soldAt)}
          {data.customerName ? ` · ${data.customerName}` : ""}
        </Text>
        <View style={styles.lines}>
          {data.lines.map((line, index) => (
            <View key={`${line.name}-${index}`} style={styles.line}>
              <MoneyRow label={`${line.qty} × ${line.name}`} value={formatUsd(line.amountCents)} />
              {line.multibuyDiscountCents > 0 || line.lineDiscountCents > 0 ? (
                <Text variant="caption" tone="secondary">
                  {[
                    line.multibuyDiscountCents > 0
                      ? `multi-buy −${formatUsd(line.multibuyDiscountCents)}`
                      : null,
                    line.lineDiscountCents > 0
                      ? `discount −${formatUsd(line.lineDiscountCents)}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
        {data.cartDiscountCents > 0 ? (
          <MoneyRow label="Discount" value={`−${formatUsd(data.cartDiscountCents)}`} />
        ) : null}
        <MoneyRow label="Total" value={formatUsd(data.totalCents)} strong />
        {data.payments.map((p, index) => (
          <MoneyRow
            key={index}
            label={
              p.amountCents < 0
                ? `Refunded (${PAYMENT_METHOD_LABELS[p.method]})`
                : p.method === "cash" && p.changeCents
                  ? `Cash ${formatUsd(p.tenderedCents ?? 0)}, change ${formatUsd(p.changeCents)}`
                  : PAYMENT_METHOD_LABELS[p.method]
            }
            value={formatUsd(p.amountCents)}
          />
        ))}
      </Card>
      {error ? <Banner tone="danger" title="Couldn't send the receipt" message={error} /> : null}
      <Button
        label={busy === "text" ? "Opening WhatsApp…" : "Send on WhatsApp"}
        size="large"
        disabled={busy !== null}
        onPress={() => run("text")}
        accessibilityHint={
          phone ? "Opens a chat with the customer" : "Opens WhatsApp to choose a chat"
        }
      />
      <Button
        label={busy === "pdf" ? "Making PDF…" : "Share PDF receipt"}
        variant="secondary"
        disabled={busy !== null}
        onPress={() => run("pdf")}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.md },
  card: { gap: space.sm },
  lines: { gap: space.sm, marginVertical: space.sm },
  line: { gap: space.xxs },
});
